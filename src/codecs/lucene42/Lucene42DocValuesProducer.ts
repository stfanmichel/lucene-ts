/*
 * Licensed to the Apache Software Foundation (ASF) under one or more
 * contributor license agreements.  See the NOTICE file distributed with
 * this work for additional information regarding copyright ownership.
 * The ASF licenses this file to You under the Apache License, Version 2.0
 * (the "License"); you may not use this file except in compliance with
 * the License.  You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Port of org.apache.lucene.codecs.lucene42.Lucene42DocValuesProducer (Lucene 5.2.1 backward-codecs).
// Deviations: single-threaded (no synchronized / AtomicLong); Java long data values are bigints while offsets, counts and
// ordinals are numbers; FST<Long> is FST<bigint>; JVM-measured shallowSizeOfInstance(Lucene42DocValuesProducer) = 72.

import { AssertionError, IllegalStateException, UnsupportedOperationException } from "../../errors.js";
import { BinaryDocValues } from "../../index/BinaryDocValues.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { DocValues } from "../../index/DocValues.js";
import { DocValuesType } from "../../index/DocValuesType.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { NumericDocValues } from "../../index/NumericDocValues.js";
import type { PostingsEnum } from "../../index/PostingsEnum.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { SortedDocValues } from "../../index/SortedDocValues.js";
import type { SortedNumericDocValues } from "../../index/SortedNumericDocValues.js";
import { SortedSetDocValues } from "../../index/SortedSetDocValues.js";
import { TermsEnum, TermsEnumSeekStatus } from "../../index/TermsEnum.js";
import { ByteArrayDataInput } from "../../store/ByteArrayDataInput.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { Bits } from "../../util/Bits.js";
import { BytesRef } from "../../util/BytesRef.js";
import { BytesRefBuilder } from "../../util/BytesRefBuilder.js";
import { IOUtils } from "../../util/IOUtils.js";
import type { IntsRef } from "../../util/IntsRef.js";
import { IntsRefBuilder } from "../../util/IntsRefBuilder.js";
import { PagedBytes } from "../../util/PagedBytes.js";
import { RamUsageEstimator } from "../../util/RamUsageEstimator.js";
import { BytesRefFSTEnum } from "../../util/fst/BytesRefFSTEnum.js";
import { FST, FSTArc } from "../../util/fst/FST.js";
import { PositiveIntOutputs } from "../../util/fst/PositiveIntOutputs.js";
import { Util } from "../../util/fst/Util.js";
import { BlockPackedReader } from "../../util/packed/BlockPackedReader.js";
import { MonotonicBlockPackedReader } from "../../util/packed/MonotonicBlockPackedReader.js";
import { PackedInts, PackedIntsFormat } from "../../util/packed/PackedInts.js";
import { CodecUtil } from "../CodecUtil.js";
import { DocValuesProducer } from "../DocValuesProducer.js";

/** metadata entry for a numeric field */
class NumericEntry {
  offset = 0;
  format = 0;
  packedIntsVersion = 0;
}

/** metadata entry for a binary field */
class BinaryEntry {
  offset = 0;
  numBytes = 0;
  minLength = 0;
  maxLength = 0;
  packedIntsVersion = 0;
  blockSize = 0;
}

/** metadata entry for a FST field */
class FSTEntry {
  offset = 0;
  numOrds = 0;
}

const signedByte = (b: number): number => (b << 24) >> 24;

/**
 * Reader for 4.2 docvalues
 * @deprecated only for reading old 4.x segments
 */
export class Lucene42DocValuesProducer extends DocValuesProducer {
  static readonly NUMBER = 0;
  static readonly BYTES = 1;
  static readonly FST = 2;

  static readonly BLOCK_SIZE = 4096;

  static readonly DELTA_COMPRESSED = 0;
  static readonly TABLE_COMPRESSED = 1;
  static readonly UNCOMPRESSED = 2;
  static readonly GCD_COMPRESSED = 3;

  static readonly VERSION_START = 0;
  static readonly VERSION_GCD_COMPRESSION = 1;
  static readonly VERSION_CHECKSUM = 2;
  static readonly VERSION_CURRENT = Lucene42DocValuesProducer.VERSION_CHECKSUM;

  // metadata maps (just file pointers and minimal stuff)
  private readonly numerics: Map<string, NumericEntry>;
  private readonly binaries: Map<string, BinaryEntry>;
  private readonly fsts: Map<string, FSTEntry>;
  private readonly data: IndexInput;
  private readonly version: number;
  private readonly numEntries: number;

  // ram instances we have already loaded
  private readonly numericInstances = new Map<string, NumericDocValues>();
  private readonly binaryInstances = new Map<string, BinaryDocValues>();
  private readonly fstInstances = new Map<string, FST<bigint>>();

  private readonly numericInfo = new Map<string, Accountable>();
  private readonly binaryInfo = new Map<string, Accountable>();
  private readonly addressInfo = new Map<string, Accountable>();

  private readonly maxDoc: number;
  private ramBytesUsed_: number;

  private readonly merging: boolean;

  // clone for merge: when merging we don't do any instances.put()s
  constructor(original: Lucene42DocValuesProducer);
  constructor(state: SegmentReadState, dataCodec: string, dataExtension: string, metaCodec: string, metaExtension: string);
  constructor(a: Lucene42DocValuesProducer | SegmentReadState, dataCodec?: string, dataExtension?: string, metaCodec?: string, metaExtension?: string) {
    super();
    if (a instanceof Lucene42DocValuesProducer) {
      const original = a;
      this.numerics = original.numerics;
      this.binaries = original.binaries;
      this.fsts = original.fsts;
      this.data = original.data.clone();
      this.version = original.version;
      this.numEntries = original.numEntries;

      for (const [k, v] of original.numericInstances) this.numericInstances.set(k, v);
      for (const [k, v] of original.binaryInstances) this.binaryInstances.set(k, v);
      for (const [k, v] of original.fstInstances) this.fstInstances.set(k, v);
      for (const [k, v] of original.numericInfo) this.numericInfo.set(k, v);
      for (const [k, v] of original.binaryInfo) this.binaryInfo.set(k, v);
      for (const [k, v] of original.addressInfo) this.addressInfo.set(k, v);

      this.maxDoc = original.maxDoc;
      this.ramBytesUsed_ = original.ramBytesUsed_;
      this.merging = true;
      return;
    }
    const state = a;
    this.maxDoc = state.segmentInfo.maxDoc();
    this.merging = false;
    const metaName = IndexFileNames.segmentFileName(state.segmentInfo.name, state.segmentSuffix, metaExtension!);
    // read in the entries from the metadata file.
    const in_ = state.directory.openChecksumInput(metaName, state.context);
    let success = false;
    this.ramBytesUsed_ = 72; // RamUsageEstimator.shallowSizeOfInstance(getClass()) measured on the JVM
    try {
      this.version = CodecUtil.checkHeader(in_, metaCodec!, Lucene42DocValuesProducer.VERSION_START, Lucene42DocValuesProducer.VERSION_CURRENT);
      this.numerics = new Map();
      this.binaries = new Map();
      this.fsts = new Map();
      this.numEntries = this.readFields(in_, state.fieldInfos);

      if (this.version >= Lucene42DocValuesProducer.VERSION_CHECKSUM) {
        CodecUtil.checkFooter(in_);
      } else {
        CodecUtil.checkEOF(in_);
      }

      success = true;
    } finally {
      if (success) {
        IOUtils.close(in_);
      } else {
        IOUtils.closeWhileHandlingException(in_);
      }
    }

    const dataName = IndexFileNames.segmentFileName(state.segmentInfo.name, state.segmentSuffix, dataExtension!);
    this.data = state.directory.openInput(dataName, state.context);
    success = false;
    try {
      const version2 = CodecUtil.checkHeader(this.data, dataCodec!, Lucene42DocValuesProducer.VERSION_START, Lucene42DocValuesProducer.VERSION_CURRENT);
      if (this.version !== version2) {
        throw new CorruptIndexException("Format versions mismatch: meta=" + this.version + ", data=" + version2, this.data);
      }

      if (this.version >= Lucene42DocValuesProducer.VERSION_CHECKSUM) {
        // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least verify
        // proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap and can
        // detect some forms of corruption such as file truncation.
        CodecUtil.retrieveChecksum(this.data);
      }

      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(this.data);
      }
    }
  }

  private readFields(meta: IndexInput, infos: FieldInfos): number {
    const C = Lucene42DocValuesProducer;
    let numEntries = 0;
    let fieldNumber = meta.readVInt();
    while (fieldNumber !== -1) {
      numEntries++;
      const info = infos.fieldInfo(fieldNumber);
      if (info === null) {
        // trickier to validate more: because we re-use for norms, because we use multiple entries for "composite" types
        // like sortedset, etc.
        throw new CorruptIndexException("Invalid field number: " + fieldNumber, meta);
      }
      const fieldType = signedByte(meta.readByte());
      if (fieldType === C.NUMBER) {
        const entry = new NumericEntry();
        entry.offset = Number(meta.readLong());
        entry.format = signedByte(meta.readByte());
        switch (entry.format) {
          case C.DELTA_COMPRESSED:
          case C.TABLE_COMPRESSED:
          case C.GCD_COMPRESSED:
          case C.UNCOMPRESSED:
            break;
          default:
            throw new CorruptIndexException("Unknown format: " + entry.format, meta);
        }
        if (entry.format !== C.UNCOMPRESSED) {
          entry.packedIntsVersion = meta.readVInt();
        }
        this.numerics.set(info.name, entry);
      } else if (fieldType === C.BYTES) {
        const entry = new BinaryEntry();
        entry.offset = Number(meta.readLong());
        entry.numBytes = Number(meta.readLong());
        entry.minLength = meta.readVInt();
        entry.maxLength = meta.readVInt();
        if (entry.minLength !== entry.maxLength) {
          entry.packedIntsVersion = meta.readVInt();
          entry.blockSize = meta.readVInt();
        }
        this.binaries.set(info.name, entry);
      } else if (fieldType === C.FST) {
        const entry = new FSTEntry();
        entry.offset = Number(meta.readLong());
        entry.numOrds = Number(meta.readVLong());
        this.fsts.set(info.name, entry);
      } else {
        throw new CorruptIndexException("invalid entry type: " + fieldType, meta);
      }
      fieldNumber = meta.readVInt();
    }
    return numEntries;
  }

  getNumeric(field: FieldInfo): NumericDocValues {
    let instance = this.numericInstances.get(field.name);
    if (instance === undefined) {
      instance = this.loadNumeric(field);
      if (!this.merging) {
        this.numericInstances.set(field.name, instance);
      }
    }
    return instance;
  }

  ramBytesUsed(): number {
    return this.ramBytesUsed_;
  }

  getChildResources(): readonly Accountable[] {
    return [
      ...Accountables.namedAccountables("numeric field", this.numericInfo),
      ...Accountables.namedAccountables("binary field", this.binaryInfo),
      ...Accountables.namedAccountables("addresses field", this.addressInfo),
      ...Accountables.namedAccountables("terms dict field", this.fstInstances),
    ];
  }

  checkIntegrity(): void {
    if (this.version >= Lucene42DocValuesProducer.VERSION_CHECKSUM) {
      CodecUtil.checksumEntireFile(this.data);
    }
  }

  override toString(): string {
    return "Lucene42DocValuesProducer(entries=" + this.numEntries + ")";
  }

  private loadNumeric(field: FieldInfo): NumericDocValues {
    const C = Lucene42DocValuesProducer;
    const entry = this.numerics.get(field.name)!;
    const data = this.data;
    const maxDoc = this.maxDoc;
    data.seek(entry.offset);
    switch (entry.format) {
      case C.TABLE_COMPRESSED: {
        const size = data.readVInt();
        if (size > 256) {
          throw new CorruptIndexException("TABLE_COMPRESSED cannot have more than 256 distinct values, got=" + size, data);
        }
        const decode = new BigInt64Array(size);
        for (let i = 0; i < decode.length; i++) {
          decode[i] = data.readLong();
        }
        const formatID = data.readVInt();
        const bitsPerValue = data.readVInt();
        const ordsReader = PackedInts.getReaderNoHeader(data, PackedIntsFormat.byId(formatID), entry.packedIntsVersion, maxDoc, bitsPerValue);
        if (!this.merging) {
          this.ramBytesUsed_ += RamUsageEstimator.sizeOf(decode) + ordsReader.ramBytesUsed();
          this.numericInfo.set(field.name, ordsReader);
        }
        return new (class extends NumericDocValues {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            return decode[Number(ordsReader.get(docID))]!;
          }
        })();
      }
      case C.DELTA_COMPRESSED: {
        const blockSize = data.readVInt();
        const reader = new BlockPackedReader(data, entry.packedIntsVersion, blockSize, maxDoc, false);
        if (!this.merging) {
          this.ramBytesUsed_ += reader.ramBytesUsed();
          this.numericInfo.set(field.name, reader);
        }
        return reader as unknown as NumericDocValues;
      }
      case C.UNCOMPRESSED: {
        const bytes = new Uint8Array(maxDoc);
        data.readBytes(bytes, 0, bytes.length);
        if (!this.merging) {
          this.ramBytesUsed_ += RamUsageEstimator.sizeOf(bytes);
          this.numericInfo.set(field.name, Accountables.namedAccountable("byte array", maxDoc));
        }
        return new (class extends NumericDocValues {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            return BigInt(signedByte(bytes[docID]!));
          }
        })();
      }
      case C.GCD_COMPRESSED: {
        const min = data.readLong();
        const mult = data.readLong();
        const quotientBlockSize = data.readVInt();
        const quotientReader = new BlockPackedReader(data, entry.packedIntsVersion, quotientBlockSize, maxDoc, false);
        if (!this.merging) {
          this.ramBytesUsed_ += quotientReader.ramBytesUsed();
          this.numericInfo.set(field.name, quotientReader);
        }
        return new (class extends NumericDocValues {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            return BigInt.asIntN(64, min + mult * quotientReader.get(docID));
          }
        })();
      }
      default:
        throw new AssertionError();
    }
  }

  getBinary(field: FieldInfo): BinaryDocValues {
    let instance = this.binaryInstances.get(field.name);
    if (instance === undefined) {
      instance = this.loadBinary(field);
      if (!this.merging) {
        this.binaryInstances.set(field.name, instance);
      }
    }
    return instance;
  }

  private loadBinary(field: FieldInfo): BinaryDocValues {
    const entry = this.binaries.get(field.name)!;
    this.data.seek(entry.offset);
    const bytes = new PagedBytes(16);
    bytes.copy(this.data, entry.numBytes);
    const bytesReader = bytes.freeze(true);
    if (!this.merging) {
      this.binaryInfo.set(field.name, bytesReader);
    }
    if (entry.minLength === entry.maxLength) {
      const fixedLength = entry.minLength;
      if (!this.merging) {
        this.ramBytesUsed_ += bytesReader.ramBytesUsed();
      }
      return new (class extends BinaryDocValues {
        constructor() {
          super();
        }
        get(docID: number): BytesRef {
          const term = new BytesRef();
          bytesReader.fillSlice(term, fixedLength * docID, fixedLength);
          return term;
        }
      })();
    } else {
      const addresses = MonotonicBlockPackedReader.of(this.data, entry.packedIntsVersion, entry.blockSize, this.maxDoc, false);
      if (!this.merging) {
        this.addressInfo.set(field.name, addresses);
        this.ramBytesUsed_ += bytesReader.ramBytesUsed() + addresses.ramBytesUsed();
      }
      return new (class extends BinaryDocValues {
        constructor() {
          super();
        }
        get(docID: number): BytesRef {
          const startAddress = docID === 0 ? 0 : Number(addresses.get(docID - 1));
          const endAddress = Number(addresses.get(docID));
          const term = new BytesRef();
          bytesReader.fillSlice(term, startAddress, endAddress - startAddress);
          return term;
        }
      })();
    }
  }

  private loadFST(field: FieldInfo, entry: FSTEntry): FST<bigint> {
    let instance = this.fstInstances.get(field.name);
    if (instance === undefined) {
      this.data.seek(entry.offset);
      instance = new FST<bigint>(this.data, PositiveIntOutputs.getSingleton());
      if (!this.merging) {
        this.ramBytesUsed_ += instance.ramBytesUsed();
        this.fstInstances.set(field.name, instance);
      }
    }
    return instance;
  }

  getSorted(field: FieldInfo): SortedDocValues {
    const entry = this.fsts.get(field.name)!;
    const instance = this.loadFST(field, entry);
    const docToOrd = this.getNumeric(field);
    const fst = instance;

    // per-thread resources
    const in_ = fst.getBytesReader();
    const firstArc = new FSTArc<bigint>();
    const scratchArc = new FSTArc<bigint>();
    const scratchInts = new IntsRefBuilder();
    const fstEnum = new BytesRefFSTEnum<bigint>(fst);

    return new (class extends SortedDocValues {
      private readonly term = new BytesRefBuilder();
      constructor() {
        super();
      }
      getOrd(docID: number): number {
        return Number(docToOrd.get(docID));
      }
      lookupOrd(ord: number): BytesRef {
        in_.setPosition(0);
        fst.getFirstArc(firstArc);
        const output = Util.getByOutput(fst, BigInt(ord), in_, firstArc, scratchArc, scratchInts) as IntsRef;
        this.term.grow(output.length);
        this.term.clear();
        return Util.toBytesRef(output, this.term);
      }
      override lookupTerm(key: BytesRef): number {
        const o = fstEnum.seekCeil(key);
        if (o === null) {
          return -this.getValueCount() - 1;
        } else if (o.input.equals(key)) {
          return Number(o.output);
        } else {
          return Number(-o.output) - 1;
        }
      }
      getValueCount(): number {
        return entry.numOrds;
      }
      override termsEnum(): TermsEnum {
        return new FSTTermsEnum(fst);
      }
    })();
  }

  getSortedSet(field: FieldInfo): SortedSetDocValues {
    const entry = this.fsts.get(field.name)!;
    if (entry.numOrds === 0) {
      return DocValues.emptySortedSet(); // empty FST!
    }
    const instance = this.loadFST(field, entry);
    const docToOrds = this.getBinary(field);
    const fst = instance;

    // per-thread resources
    const in_ = fst.getBytesReader();
    const firstArc = new FSTArc<bigint>();
    const scratchArc = new FSTArc<bigint>();
    const scratchInts = new IntsRefBuilder();
    const fstEnum = new BytesRefFSTEnum<bigint>(fst);
    const input = new ByteArrayDataInput();
    return new (class extends SortedSetDocValues {
      private readonly term = new BytesRefBuilder();
      private currentOrd = 0n;
      constructor() {
        super();
      }
      nextOrd(): number {
        if (input.eof()) {
          return SortedSetDocValues.NO_MORE_ORDS;
        } else {
          this.currentOrd += input.readVLong();
          return Number(this.currentOrd);
        }
      }
      setDocument(docID: number): void {
        const ordsRef = docToOrds.get(docID);
        input.reset(ordsRef.bytes, ordsRef.offset, ordsRef.length);
        this.currentOrd = 0n;
      }
      lookupOrd(ord: number): BytesRef {
        in_.setPosition(0);
        fst.getFirstArc(firstArc);
        const output = Util.getByOutput(fst, BigInt(ord), in_, firstArc, scratchArc, scratchInts) as IntsRef;
        this.term.grow(output.length);
        this.term.clear();
        return Util.toBytesRef(output, this.term);
      }
      override lookupTerm(key: BytesRef): number {
        const o = fstEnum.seekCeil(key);
        if (o === null) {
          return -this.getValueCount() - 1;
        } else if (o.input.equals(key)) {
          return Number(o.output);
        } else {
          return Number(-o.output - 1n);
        }
      }
      getValueCount(): number {
        return entry.numOrds;
      }
      override termsEnum(): TermsEnum {
        return new FSTTermsEnum(fst);
      }
    })();
  }

  getDocsWithField(field: FieldInfo): Bits {
    if (field.getDocValuesType() === DocValuesType.SORTED_SET) {
      return DocValues.docsWithValue(this.getSortedSet(field), this.maxDoc);
    } else {
      return new Bits.MatchAllBits(this.maxDoc);
    }
  }

  getSortedNumeric(_field: FieldInfo): SortedNumericDocValues {
    throw new IllegalStateException("Lucene 4.2 does not support SortedNumeric: how did you pull this off?");
  }

  override getMergeInstance(): DocValuesProducer {
    return new Lucene42DocValuesProducer(this);
  }

  close(): void {
    this.data.close();
  }
}

/** exposes FSTEnum directly as a TermsEnum: avoids binary-search next() */
export class FSTTermsEnum extends TermsEnum {
  private readonly in_: BytesRefFSTEnum<bigint>;

  // this is all for the complicated seek(ord)...
  // maybe we should add a FSTEnum that supports this operation?
  private readonly fst: FST<bigint>;
  private readonly bytesReader;
  private readonly firstArc = new FSTArc<bigint>();
  private readonly scratchArc = new FSTArc<bigint>();
  private readonly scratchInts = new IntsRefBuilder();

  constructor(fst: FST<bigint>) {
    super();
    this.fst = fst;
    this.in_ = new BytesRefFSTEnum<bigint>(fst);
    this.bytesReader = fst.getBytesReader();
  }

  next(): BytesRef | null {
    const io = this.in_.next();
    if (io === null) {
      return null;
    } else {
      return io.input;
    }
  }

  seekCeil(text: BytesRef): TermsEnumSeekStatus {
    if (this.in_.seekCeil(text) === null) {
      return TermsEnumSeekStatus.END;
    } else if (this.term().equals(text)) {
      // TODO: add SeekStatus to FSTEnum like in https://issues.apache.org/jira/browse/LUCENE-3729
      // to remove this comparision?
      return TermsEnumSeekStatus.FOUND;
    } else {
      return TermsEnumSeekStatus.NOT_FOUND;
    }
  }

  protected override seekExactTerm(text: BytesRef): boolean {
    return this.in_.seekExact(text) !== null;
  }

  protected seekExactOrd(ord: number): void {
    // TODO: would be better to make this simpler and faster.
    // but we dont want to introduce a bug that corrupts our enum state!
    this.bytesReader.setPosition(0);
    this.fst.getFirstArc(this.firstArc);
    const output = Util.getByOutput(this.fst, BigInt(ord), this.bytesReader, this.firstArc, this.scratchArc, this.scratchInts) as IntsRef;
    const scratchBytes = new BytesRefBuilder();
    scratchBytes.clear();
    Util.toBytesRef(output, scratchBytes);
    // TODO: we could do this lazily, better to try to push into FSTEnum though?
    this.in_.seekExact(scratchBytes.get());
  }

  term(): BytesRef {
    return this.in_.current().input;
  }

  ord(): number {
    return Number(this.in_.current().output);
  }

  docFreq(): number {
    throw new UnsupportedOperationException();
  }

  totalTermFreq(): number {
    throw new UnsupportedOperationException();
  }

  postings(_liveDocs: Bits | null, _reuse: PostingsEnum | null, _flags?: number): PostingsEnum | null {
    throw new UnsupportedOperationException();
  }
}
