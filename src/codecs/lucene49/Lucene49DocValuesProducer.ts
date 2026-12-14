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

// Port of org.apache.lucene.codecs.lucene49.Lucene49DocValuesProducer (Lucene 5.2.1 backward-codecs).
// Deviations: single-threaded (no synchronized / AtomicLong); Java long data values (minValue, gcd, table, doc values)
// are bigints while offsets, counts and ordinals are numbers; arithmetic on values wraps to 64 bits like Java's;
// LongBinaryDocValues is BinaryDocValues itself (get(long) and get(int) are one method);
// JVM-measured shallowSizeOfInstance(Lucene49DocValuesProducer) = 64.

import { AssertionError, UnsupportedOperationException } from "../../errors.js";
import { BinaryDocValues } from "../../index/BinaryDocValues.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { DocValues } from "../../index/DocValues.js";
import { DocValuesType } from "../../index/DocValuesType.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { NumericDocValues } from "../../index/NumericDocValues.js";
import { RandomAccessOrds } from "../../index/RandomAccessOrds.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { SortedDocValues } from "../../index/SortedDocValues.js";
import { SortedNumericDocValues } from "../../index/SortedNumericDocValues.js";
import { SortedSetDocValues } from "../../index/SortedSetDocValues.js";
import type { PostingsEnum } from "../../index/PostingsEnum.js";
import { TermsEnum, TermsEnumSeekStatus } from "../../index/TermsEnum.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { lassert } from "../../util/assertions.js";
import { Bits } from "../../util/Bits.js";
import { BytesRef } from "../../util/BytesRef.js";
import { IOUtils } from "../../util/IOUtils.js";
import { LongValues } from "../../util/LongValues.js";
import { RamUsageEstimator } from "../../util/RamUsageEstimator.js";
import { DirectReader } from "../../util/packed/DirectReader.js";
import { MonotonicBlockPackedReader } from "../../util/packed/MonotonicBlockPackedReader.js";
import { CodecUtil } from "../CodecUtil.js";
import { DocValuesProducer } from "../DocValuesProducer.js";
import { Lucene49DocValuesConsumer as C } from "./Lucene49DocValuesConsumer.js";
import { Lucene49DocValuesFormat } from "./Lucene49DocValuesFormat.js";

// protected constructor of LongValues: a thin public subclass for the anonymous instances below
abstract class LongValuesBase extends LongValues {
  constructor() {
    super();
  }
}

const wrap64 = (x: bigint): bigint => BigInt.asIntN(64, x);

/** metadata entry for a numeric docvalues field */
class NumericEntry {
  /** offset to the bitset representing docsWithField, or -1 if no documents have missing values */
  missingOffset = 0;
  /** offset to the actual numeric values */
  offset = 0;
  /** end offset to the actual numeric values */
  endOffset = 0;
  /** bits per value used to pack the numeric values */
  bitsPerValue = 0;
  format = 0;
  /** packed ints version used to encode these numerics */
  packedIntsVersion = 0;
  /** count of values written */
  count = 0;
  /** packed ints blocksize */
  blockSize = 0;
  minValue = 0n;
  gcd = 0n;
  table: BigInt64Array = new BigInt64Array(0);
}

/** metadata entry for a binary docvalues field */
class BinaryEntry {
  /** offset to the bitset representing docsWithField, or -1 if no documents have missing values */
  missingOffset = 0;
  /** offset to the actual binary values */
  offset = 0;
  format = 0;
  /** count of values written */
  count = 0;
  minLength = 0;
  maxLength = 0;
  /** offset to the addressing data that maps a value to its slice of the byte[] */
  addressesOffset = 0;
  /** interval of shared prefix chunks (when using prefix-compressed binary) */
  addressInterval = 0;
  /** packed ints version used to encode addressing information */
  packedIntsVersion = 0;
  /** packed ints blocksize */
  blockSize = 0;
}

/** metadata entry for a sorted-set docvalues field */
class SortedSetEntry {
  format = 0;
}

// in the compressed case, we add a few additional operations for more efficient reverse lookup and enumeration
class CompressedBinaryDocValues extends BinaryDocValues {
  readonly bytes: BinaryEntry;
  readonly interval: number;
  readonly numValues: number;
  readonly numIndexValues: number;
  readonly addresses: MonotonicBlockPackedReader;
  readonly data: IndexInput;
  readonly termsEnum_: CompressedBinaryTermsEnum;

  constructor(bytes: BinaryEntry, addresses: MonotonicBlockPackedReader, data: IndexInput) {
    super();
    this.bytes = bytes;
    this.interval = bytes.addressInterval;
    this.addresses = addresses;
    this.data = data;
    this.numValues = bytes.count;
    this.numIndexValues = addresses.size();
    this.termsEnum_ = this.makeTermsEnum(data);
  }

  get(id: number): BytesRef {
    this.termsEnum_.seekExactOrdinal(id);
    return this.termsEnum_.term();
  }

  lookupTerm(key: BytesRef): number {
    const status = this.termsEnum_.seekCeil(key);
    if (status === TermsEnumSeekStatus.END) {
      return -this.numValues - 1;
    } else if (status === TermsEnumSeekStatus.FOUND) {
      return this.termsEnum_.ord();
    } else {
      return -this.termsEnum_.ord() - 1;
    }
  }

  getTermsEnum(): TermsEnum {
    return this.makeTermsEnum(this.data.clone());
  }

  private makeTermsEnum(input: IndexInput): CompressedBinaryTermsEnum {
    input.seek(this.bytes.offset);
    return new CompressedBinaryTermsEnum(this, input);
  }
}

class CompressedBinaryTermsEnum extends TermsEnum {
  private currentOrd = -1;
  // TODO: maxLength is negative when all terms are merged away...
  private readonly term_: BytesRef;

  constructor(
    private readonly outer: CompressedBinaryDocValues,
    private readonly input: IndexInput,
  ) {
    super();
    this.term_ = new BytesRef(outer.bytes.maxLength < 0 ? 0 : outer.bytes.maxLength);
  }

  next(): BytesRef | null {
    if (++this.currentOrd >= this.outer.numValues) {
      return null;
    } else {
      const start = this.input.readVInt();
      const suffix = this.input.readVInt();
      this.input.readBytes(this.term_.bytes, start, suffix);
      this.term_.length = start + suffix;
      return this.term_;
    }
  }

  seekCeil(text: BytesRef): TermsEnumSeekStatus {
    // binary-search just the index values to find the block, then scan within the block
    let low = 0;
    let high = this.outer.numIndexValues - 1;
    const interval = this.outer.interval;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      this.seekExactOrdinal(mid * interval);
      const cmp = this.term_.compareTo(text);

      if (cmp < 0) {
        low = mid + 1;
      } else if (cmp > 0) {
        high = mid - 1;
      } else {
        // we got lucky, found an indexed term
        return TermsEnumSeekStatus.FOUND;
      }
    }

    if (this.outer.numIndexValues === 0) {
      return TermsEnumSeekStatus.END;
    }

    // block before insertion point
    const block = low - 1;
    this.seekExactOrdinal(block < 0 ? -1 : block * interval);

    while (this.next() !== null) {
      const cmp = this.term_.compareTo(text);
      if (cmp === 0) {
        return TermsEnumSeekStatus.FOUND;
      } else if (cmp > 0) {
        return TermsEnumSeekStatus.NOT_FOUND;
      }
    }

    return TermsEnumSeekStatus.END;
  }

  /** Java's seekExact(long ord) */
  seekExactOrdinal(ord: number): void {
    const interval = this.outer.interval;
    // Java long division truncates toward zero
    const block = Math.trunc(ord / interval);

    if (ord >= this.currentOrd && block === Math.trunc(this.currentOrd / interval)) {
      // seek within current block
    } else {
      // position before start of block
      this.currentOrd = ord - (ord % interval) - 1;
      this.input.seek(this.outer.bytes.offset + Number(this.outer.addresses.get(block)));
    }

    while (this.currentOrd < ord) {
      this.next();
    }
  }

  protected seekExactOrd(ord: number): void {
    this.seekExactOrdinal(ord);
  }

  term(): BytesRef {
    return this.term_;
  }

  ord(): number {
    return this.currentOrd;
  }

  docFreq(): number {
    throw new UnsupportedOperationException();
  }

  totalTermFreq(): number {
    return -1;
  }

  postings(_liveDocs: Bits | null, _reuse: PostingsEnum | null, _flags?: number): PostingsEnum | null {
    throw new UnsupportedOperationException();
  }
}

/**
 * reader for {@link Lucene49DocValuesFormat}
 * @deprecated Only for reading old 4.x segments
 */

export class Lucene49DocValuesProducer extends DocValuesProducer {
  private readonly numerics = new Map<string, NumericEntry>();
  private readonly binaries = new Map<string, BinaryEntry>();
  private readonly sortedSets = new Map<string, SortedSetEntry>();
  private readonly sortedNumerics = new Map<string, SortedSetEntry>();
  private readonly ords = new Map<string, NumericEntry>();
  private readonly ordIndexes = new Map<string, NumericEntry>();
  private readonly numFields: number;
  private ramBytesUsed_: number;
  private readonly data: IndexInput;
  private readonly maxDoc: number;

  // memory-resident structures
  private readonly addressInstances = new Map<string, MonotonicBlockPackedReader>();
  private readonly ordIndexInstances = new Map<string, MonotonicBlockPackedReader>();

  private readonly merging: boolean;

  // clone for merge: when merging we don't do any instances.put()s
  constructor(original: Lucene49DocValuesProducer);
  /** expert: instantiates a new reader */
  constructor(state: SegmentReadState, dataCodec: string, dataExtension: string, metaCodec: string, metaExtension: string);
  constructor(a: Lucene49DocValuesProducer | SegmentReadState, dataCodec?: string, dataExtension?: string, metaCodec?: string, metaExtension?: string) {
    super();
    if (a instanceof Lucene49DocValuesProducer) {
      const original = a;
      for (const [k, v] of original.numerics) this.numerics.set(k, v);
      for (const [k, v] of original.binaries) this.binaries.set(k, v);
      for (const [k, v] of original.sortedSets) this.sortedSets.set(k, v);
      for (const [k, v] of original.sortedNumerics) this.sortedNumerics.set(k, v);
      for (const [k, v] of original.ords) this.ords.set(k, v);
      for (const [k, v] of original.ordIndexes) this.ordIndexes.set(k, v);
      this.numFields = original.numFields;
      this.ramBytesUsed_ = original.ramBytesUsed();
      this.data = original.data.clone();
      this.maxDoc = original.maxDoc;

      for (const [k, v] of original.addressInstances) this.addressInstances.set(k, v);
      for (const [k, v] of original.ordIndexInstances) this.ordIndexInstances.set(k, v);
      this.merging = true;
      return;
    }
    const state = a;
    const metaName = IndexFileNames.segmentFileName(state.segmentInfo.name, state.segmentSuffix, metaExtension!);
    this.maxDoc = state.segmentInfo.maxDoc();
    this.merging = false;

    let version = -1;
    let numFields = -1;

    // read in the entries from the metadata file.
    const in_ = state.directory.openChecksumInput(metaName, state.context);
    try {
      let priorE: unknown = null;
      try {
        version = CodecUtil.checkHeader(in_, metaCodec!, Lucene49DocValuesFormat.VERSION_START, Lucene49DocValuesFormat.VERSION_CURRENT);
        numFields = this.readFields(in_, state.fieldInfos);
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(in_, priorE);
      }
    } finally {
      in_.close();
    }

    this.numFields = numFields;
    const dataName = IndexFileNames.segmentFileName(state.segmentInfo.name, state.segmentSuffix, dataExtension!);
    this.data = state.directory.openInput(dataName, state.context);
    let success = false;
    try {
      const version2 = CodecUtil.checkHeader(this.data, dataCodec!, Lucene49DocValuesFormat.VERSION_START, Lucene49DocValuesFormat.VERSION_CURRENT);
      if (version !== version2) {
        throw new CorruptIndexException("Format versions mismatch: meta=" + version + ", data=" + version2, this.data);
      }

      // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least verify
      // proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap and can
      // detect some forms of corruption such as file truncation.
      CodecUtil.retrieveChecksum(this.data);

      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(this.data);
      }
    }

    this.ramBytesUsed_ = 64; // RamUsageEstimator.shallowSizeOfInstance(getClass()) measured on the JVM
  }

  private readSortedField(info: FieldInfo, meta: IndexInput): void {
    // sorted = binary + numeric
    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sorted entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene49DocValuesFormat.BINARY) {
      throw new CorruptIndexException("sorted entry for field: " + info.name + " is corrupt", meta);
    }
    const b = Lucene49DocValuesProducer.readBinaryEntry(meta);
    this.binaries.set(info.name, b);

    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sorted entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene49DocValuesFormat.NUMERIC) {
      throw new CorruptIndexException("sorted entry for field: " + info.name + " is corrupt", meta);
    }
    const n = this.readNumericEntry(meta);
    this.ords.set(info.name, n);
  }

  private readSortedSetFieldWithAddresses(info: FieldInfo, meta: IndexInput): void {
    // sortedset = binary + numeric (addresses) + ordIndex
    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene49DocValuesFormat.BINARY) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    const b = Lucene49DocValuesProducer.readBinaryEntry(meta);
    this.binaries.set(info.name, b);

    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene49DocValuesFormat.NUMERIC) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    const n1 = this.readNumericEntry(meta);
    this.ords.set(info.name, n1);

    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene49DocValuesFormat.NUMERIC) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    const n2 = this.readNumericEntry(meta);
    this.ordIndexes.set(info.name, n2);
  }

  private readFields(meta: IndexInput, infos: FieldInfos): number {
    let numFields = 0;
    let fieldNumber = meta.readVInt();
    while (fieldNumber !== -1) {
      numFields++;
      const info = infos.fieldInfo(fieldNumber);
      if (info === null) {
        // trickier to validate more: because we use multiple entries for "composite" types like sortedset, etc.
        throw new CorruptIndexException("Invalid field number: " + fieldNumber, meta);
      }
      const type = meta.readByte();
      if (type === Lucene49DocValuesFormat.NUMERIC) {
        this.numerics.set(info.name, this.readNumericEntry(meta));
      } else if (type === Lucene49DocValuesFormat.BINARY) {
        const b = Lucene49DocValuesProducer.readBinaryEntry(meta);
        this.binaries.set(info.name, b);
      } else if (type === Lucene49DocValuesFormat.SORTED) {
        this.readSortedField(info, meta);
      } else if (type === Lucene49DocValuesFormat.SORTED_SET) {
        const ss = this.readSortedSetEntry(meta);
        this.sortedSets.set(info.name, ss);
        if (ss.format === C.SORTED_WITH_ADDRESSES) {
          this.readSortedSetFieldWithAddresses(info, meta);
        } else if (ss.format === C.SORTED_SINGLE_VALUED) {
          if (meta.readVInt() !== fieldNumber) {
            throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
          }
          if (meta.readByte() !== Lucene49DocValuesFormat.SORTED) {
            throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
          }
          this.readSortedField(info, meta);
        } else {
          throw new AssertionError();
        }
      } else if (type === Lucene49DocValuesFormat.SORTED_NUMERIC) {
        const ss = this.readSortedSetEntry(meta);
        this.sortedNumerics.set(info.name, ss);
        if (meta.readVInt() !== fieldNumber) {
          throw new CorruptIndexException("sortednumeric entry for field: " + info.name + " is corrupt", meta);
        }
        if (meta.readByte() !== Lucene49DocValuesFormat.NUMERIC) {
          throw new CorruptIndexException("sortednumeric entry for field: " + info.name + " is corrupt", meta);
        }
        this.numerics.set(info.name, this.readNumericEntry(meta));
        if (ss.format === C.SORTED_WITH_ADDRESSES) {
          if (meta.readVInt() !== fieldNumber) {
            throw new CorruptIndexException("sortednumeric entry for field: " + info.name + " is corrupt", meta);
          }
          if (meta.readByte() !== Lucene49DocValuesFormat.NUMERIC) {
            throw new CorruptIndexException("sortednumeric entry for field: " + info.name + " is corrupt", meta);
          }
          const ordIndex = this.readNumericEntry(meta);
          this.ordIndexes.set(info.name, ordIndex);
        } else if (ss.format !== C.SORTED_SINGLE_VALUED) {
          throw new AssertionError();
        }
      } else {
        throw new CorruptIndexException("invalid type: " + type, meta);
      }
      fieldNumber = meta.readVInt();
    }
    return numFields;
  }

  private readNumericEntry(meta: IndexInput): NumericEntry {
    const entry = new NumericEntry();
    entry.format = meta.readVInt();
    entry.missingOffset = Number(meta.readLong());
    entry.offset = Number(meta.readLong());
    entry.count = Number(meta.readVLong());
    switch (entry.format) {
      case C.GCD_COMPRESSED:
        entry.minValue = meta.readLong();
        entry.gcd = meta.readLong();
        entry.bitsPerValue = meta.readVInt();
        break;
      case C.TABLE_COMPRESSED: {
        const uniqueValues = meta.readVInt();
        if (uniqueValues > 256) {
          throw new CorruptIndexException("TABLE_COMPRESSED cannot have more than 256 distinct values, got=" + uniqueValues, meta);
        }
        entry.table = new BigInt64Array(uniqueValues);
        for (let i = 0; i < uniqueValues; ++i) {
          entry.table[i] = meta.readLong();
        }
        entry.bitsPerValue = meta.readVInt();
        break;
      }
      case C.DELTA_COMPRESSED:
        entry.minValue = meta.readLong();
        entry.bitsPerValue = meta.readVInt();
        break;
      case C.MONOTONIC_COMPRESSED:
        entry.packedIntsVersion = meta.readVInt();
        entry.blockSize = meta.readVInt();
        break;
      default:
        throw new CorruptIndexException("Unknown format: " + entry.format, meta);
    }
    entry.endOffset = Number(meta.readLong());
    return entry;
  }

  /** @internal */
  static readBinaryEntry(meta: IndexInput): BinaryEntry {
    const entry = new BinaryEntry();
    entry.format = meta.readVInt();
    entry.missingOffset = Number(meta.readLong());
    entry.minLength = meta.readVInt();
    entry.maxLength = meta.readVInt();
    entry.count = Number(meta.readVLong());
    entry.offset = Number(meta.readLong());
    switch (entry.format) {
      case C.BINARY_FIXED_UNCOMPRESSED:
        break;
      case C.BINARY_PREFIX_COMPRESSED:
        entry.addressInterval = meta.readVInt();
        entry.addressesOffset = Number(meta.readLong());
        entry.packedIntsVersion = meta.readVInt();
        entry.blockSize = meta.readVInt();
        break;
      case C.BINARY_VARIABLE_UNCOMPRESSED:
        entry.addressesOffset = Number(meta.readLong());
        entry.packedIntsVersion = meta.readVInt();
        entry.blockSize = meta.readVInt();
        break;
      default:
        throw new CorruptIndexException("Unknown format: " + entry.format, meta);
    }
    return entry;
  }

  private readSortedSetEntry(meta: IndexInput): SortedSetEntry {
    const entry = new SortedSetEntry();
    entry.format = meta.readVInt();
    if (entry.format !== C.SORTED_SINGLE_VALUED && entry.format !== C.SORTED_WITH_ADDRESSES) {
      throw new CorruptIndexException("Unknown format: " + entry.format, meta);
    }
    return entry;
  }

  getNumeric(field: FieldInfo): NumericDocValues {
    const entry = this.numerics.get(field.name)!;
    return this.getNumericByEntry(entry);
  }

  ramBytesUsed(): number {
    return this.ramBytesUsed_;
  }

  getChildResources(): readonly Accountable[] {
    return [
      ...Accountables.namedAccountables("addresses field", this.addressInstances),
      ...Accountables.namedAccountables("ord index field", this.ordIndexInstances),
    ];
  }

  checkIntegrity(): void {
    CodecUtil.checksumEntireFile(this.data);
  }

  override toString(): string {
    return "Lucene49DocValuesProducer(fields=" + this.numFields + ")";
  }

  private getNumericByEntry(entry: NumericEntry): LongValues {
    const slice = this.data.randomAccessSlice(entry.offset, entry.endOffset - entry.offset);
    switch (entry.format) {
      case C.DELTA_COMPRESSED: {
        const delta = entry.minValue;
        const values = DirectReader.getInstance(slice, entry.bitsPerValue);
        return new (class extends LongValuesBase {
          get(id: number): bigint {
            return wrap64(delta + values.get(id));
          }
        })();
      }
      case C.GCD_COMPRESSED: {
        const min = entry.minValue;
        const mult = entry.gcd;
        const quotientReader = DirectReader.getInstance(slice, entry.bitsPerValue);
        return new (class extends LongValuesBase {
          get(id: number): bigint {
            return wrap64(min + mult * quotientReader.get(id));
          }
        })();
      }
      case C.TABLE_COMPRESSED: {
        const table = entry.table;
        const ords = DirectReader.getInstance(slice, entry.bitsPerValue);
        return new (class extends LongValuesBase {
          get(id: number): bigint {
            return table[Number(ords.get(id))]!;
          }
        })();
      }
      default:
        throw new AssertionError();
    }
  }

  getBinary(field: FieldInfo): BinaryDocValues {
    const bytes = this.binaries.get(field.name)!;
    switch (bytes.format) {
      case C.BINARY_FIXED_UNCOMPRESSED:
        return this.getFixedBinary(field, bytes);
      case C.BINARY_VARIABLE_UNCOMPRESSED:
        return this.getVariableBinary(field, bytes);
      case C.BINARY_PREFIX_COMPRESSED:
        return this.getCompressedBinary(field, bytes);
      default:
        throw new AssertionError();
    }
  }

  private getFixedBinary(_field: FieldInfo, bytes: BinaryEntry): BinaryDocValues {
    const data = this.data.clone();

    const term = new BytesRef(bytes.maxLength);
    term.offset = 0;
    term.length = bytes.maxLength;

    return new (class extends BinaryDocValues {
      constructor() {
        super();
      }
      get(id: number): BytesRef {
        const address = bytes.offset + id * bytes.maxLength;
        data.seek(address);
        data.readBytes(term.bytes, 0, term.length);
        return term;
      }
    })();
  }

  /** returns an address instance for variable-length binary values. */
  private getAddressInstance(data: IndexInput, field: FieldInfo, bytes: BinaryEntry): MonotonicBlockPackedReader {
    let addrInstance = this.addressInstances.get(field.name);
    if (addrInstance === undefined) {
      data.seek(bytes.addressesOffset);
      addrInstance = MonotonicBlockPackedReader.of(data, bytes.packedIntsVersion, bytes.blockSize, bytes.count + 1, false);
      if (!this.merging) {
        this.addressInstances.set(field.name, addrInstance);
        this.ramBytesUsed_ += addrInstance.ramBytesUsed() + RamUsageEstimator.NUM_BYTES_INT;
      }
    }
    return addrInstance;
  }

  private getVariableBinary(field: FieldInfo, bytes: BinaryEntry): BinaryDocValues {
    const data = this.data.clone();

    const addresses = this.getAddressInstance(data, field, bytes);

    return new (class extends BinaryDocValues {
      private readonly term = new BytesRef(Math.max(0, bytes.maxLength));
      constructor() {
        super();
      }
      get(id: number): BytesRef {
        const startAddress = bytes.offset + Number(addresses.get(id));
        const endAddress = bytes.offset + Number(addresses.get(id + 1));
        const length = endAddress - startAddress;
        data.seek(startAddress);
        data.readBytes(this.term.bytes, 0, length);
        this.term.length = length;
        return this.term;
      }
    })();
  }

  /** returns an address instance for prefix-compressed binary values. */
  private getIntervalInstance(data: IndexInput, field: FieldInfo, bytes: BinaryEntry): MonotonicBlockPackedReader {
    const interval = bytes.addressInterval;
    let addrInstance = this.addressInstances.get(field.name);
    if (addrInstance === undefined) {
      data.seek(bytes.addressesOffset);
      let size: number;
      if (bytes.count % interval === 0) {
        size = bytes.count / interval;
      } else {
        size = 1 + Math.floor(bytes.count / interval);
      }
      addrInstance = MonotonicBlockPackedReader.of(data, bytes.packedIntsVersion, bytes.blockSize, size, false);
      if (!this.merging) {
        this.addressInstances.set(field.name, addrInstance);
        this.ramBytesUsed_ += addrInstance.ramBytesUsed() + RamUsageEstimator.NUM_BYTES_INT;
      }
    }
    return addrInstance;
  }

  private getCompressedBinary(field: FieldInfo, bytes: BinaryEntry): BinaryDocValues {
    const data = this.data.clone();

    const addresses = this.getIntervalInstance(data, field, bytes);

    return new CompressedBinaryDocValues(bytes, addresses, data);
  }

  getSorted(field: FieldInfo): SortedDocValues {
    const valueCount = this.binaries.get(field.name)!.count;
    const binary = this.getBinary(field);
    const entry = this.ords.get(field.name)!;
    const ordinals = this.getNumericByEntry(entry);
    return new (class extends SortedDocValues {
      constructor() {
        super();
      }
      getOrd(docID: number): number {
        return Number(ordinals.get(docID));
      }
      lookupOrd(ord: number): BytesRef {
        return binary.get(ord);
      }
      getValueCount(): number {
        return valueCount;
      }
      override lookupTerm(key: BytesRef): number {
        if (binary instanceof CompressedBinaryDocValues) {
          return binary.lookupTerm(key);
        } else {
          return super.lookupTerm(key);
        }
      }
      override termsEnum(): TermsEnum {
        if (binary instanceof CompressedBinaryDocValues) {
          return binary.getTermsEnum();
        } else {
          return super.termsEnum();
        }
      }
    })();
  }

  /** returns an address instance for sortedset ordinal lists */
  private getOrdIndexInstance(data: IndexInput, field: FieldInfo, entry: NumericEntry): MonotonicBlockPackedReader {
    let ordIndexInstance = this.ordIndexInstances.get(field.name);
    if (ordIndexInstance === undefined) {
      data.seek(entry.offset);
      ordIndexInstance = MonotonicBlockPackedReader.of(data, entry.packedIntsVersion, entry.blockSize, entry.count + 1, false);
      if (!this.merging) {
        this.ordIndexInstances.set(field.name, ordIndexInstance);
        this.ramBytesUsed_ += ordIndexInstance.ramBytesUsed() + RamUsageEstimator.NUM_BYTES_INT;
      }
    }
    return ordIndexInstance;
  }

  getSortedNumeric(field: FieldInfo): SortedNumericDocValues {
    const ss = this.sortedNumerics.get(field.name)!;
    const numericEntry = this.numerics.get(field.name)!;
    const values = this.getNumericByEntry(numericEntry);
    if (ss.format === C.SORTED_SINGLE_VALUED) {
      const docsWithField = this.getMissingBits(numericEntry.missingOffset);
      return DocValues.singleton(values, docsWithField);
    } else if (ss.format === C.SORTED_WITH_ADDRESSES) {
      const data = this.data.clone();
      const ordIndex = this.getOrdIndexInstance(data, field, this.ordIndexes.get(field.name)!);

      return new (class extends SortedNumericDocValues {
        private startOffset = 0;
        private endOffset = 0;
        constructor() {
          super();
        }
        setDocument(doc: number): void {
          this.startOffset = Number(ordIndex.get(doc));
          this.endOffset = Number(ordIndex.get(doc + 1));
        }
        valueAt(index: number): bigint {
          return values.get(this.startOffset + index);
        }
        count(): number {
          return this.endOffset - this.startOffset;
        }
      })();
    } else {
      throw new AssertionError();
    }
  }

  getSortedSet(field: FieldInfo): SortedSetDocValues {
    const ss = this.sortedSets.get(field.name)!;
    if (ss.format === C.SORTED_SINGLE_VALUED) {
      const values = this.getSorted(field);
      return DocValues.singletonSorted(values);
    } else if (ss.format !== C.SORTED_WITH_ADDRESSES) {
      throw new AssertionError();
    }

    const data = this.data.clone();
    const valueCount = this.binaries.get(field.name)!.count;
    // we keep the byte[]s and list of ords on disk, these could be large
    const binary = this.getBinary(field);
    const ordinals = this.getNumericByEntry(this.ords.get(field.name)!);
    // but the addresses to the ord stream are in RAM
    const ordIndex = this.getOrdIndexInstance(data, field, this.ordIndexes.get(field.name)!);

    return new (class extends RandomAccessOrds {
      private startOffset = 0;
      private offset = 0;
      private endOffset = 0;
      constructor() {
        super();
      }
      nextOrd(): number {
        if (this.offset === this.endOffset) {
          return SortedSetDocValues.NO_MORE_ORDS;
        } else {
          const ord = Number(ordinals.get(this.offset));
          this.offset++;
          return ord;
        }
      }
      setDocument(docID: number): void {
        this.startOffset = this.offset = Number(ordIndex.get(docID));
        this.endOffset = Number(ordIndex.get(docID + 1));
      }
      lookupOrd(ord: number): BytesRef {
        return binary.get(ord);
      }
      getValueCount(): number {
        return valueCount;
      }
      override lookupTerm(key: BytesRef): number {
        if (binary instanceof CompressedBinaryDocValues) {
          return binary.lookupTerm(key);
        } else {
          return super.lookupTerm(key);
        }
      }
      override termsEnum(): TermsEnum {
        if (binary instanceof CompressedBinaryDocValues) {
          return binary.getTermsEnum();
        } else {
          return super.termsEnum();
        }
      }
      ordAt(index: number): number {
        return Number(ordinals.get(this.startOffset + index));
      }
      cardinality(): number {
        return this.endOffset - this.startOffset;
      }
    })();
  }

  private getMissingBits(offset: number): Bits {
    if (offset === -1) {
      return new Bits.MatchAllBits(this.maxDoc);
    } else {
      const length = Math.floor((this.maxDoc + 7) / 8);
      const in_ = this.data.randomAccessSlice(offset, length);
      const maxDoc = this.maxDoc;
      return {
        get: (index: number): boolean => (in_.readByte(index >> 3) & (1 << (index & 7))) !== 0,
        length: (): number => maxDoc,
      };
    }
  }

  getDocsWithField(field: FieldInfo): Bits {
    switch (field.getDocValuesType()) {
      case DocValuesType.SORTED_SET:
        return DocValues.docsWithValue(this.getSortedSet(field), this.maxDoc);
      case DocValuesType.SORTED_NUMERIC:
        return DocValues.docsWithValue(this.getSortedNumeric(field), this.maxDoc);
      case DocValuesType.SORTED:
        return DocValues.docsWithValue(this.getSorted(field), this.maxDoc);
      case DocValuesType.BINARY: {
        const be = this.binaries.get(field.name)!;
        return this.getMissingBits(be.missingOffset);
      }
      case DocValuesType.NUMERIC: {
        const ne = this.numerics.get(field.name)!;
        return this.getMissingBits(ne.missingOffset);
      }
      default:
        throw new AssertionError();
    }
  }

  override getMergeInstance(): DocValuesProducer {
    return new Lucene49DocValuesProducer(this);
  }

  close(): void {
    this.data.close();
  }
}
