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

// Port of org.apache.lucene.codecs.lucene50.Lucene50DocValuesProducer (Lucene 5.2.1).
// Deviations: single-threaded (no synchronized / AtomicLong); Java long data values (minValue, gcd, table, doc values)
// are bigints while offsets, counts and ordinals are numbers; arithmetic on values wraps to 64 bits like Java's;
// LongBinaryDocValues is BinaryDocValues itself (get(long) and get(int) are one method);
// JVM-measured shallowSizeOfInstance(Lucene50DocValuesProducer) = 72.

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
import { PagedBytes, type PagedBytesReader } from "../../util/PagedBytes.js";
import { RamUsageEstimator } from "../../util/RamUsageEstimator.js";
import { DirectReader } from "../../util/packed/DirectReader.js";
import { MonotonicBlockPackedReader } from "../../util/packed/MonotonicBlockPackedReader.js";
import { CodecUtil } from "../CodecUtil.js";
import { DocValuesProducer } from "../DocValuesProducer.js";
import { Lucene50DocValuesConsumer as C } from "./Lucene50DocValuesConsumer.js";
import { Lucene50DocValuesFormat } from "./Lucene50DocValuesFormat.js";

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
  /** offset to the reverse index */
  reverseIndexOffset = 0;
  /** packed ints version used to encode addressing information */
  packedIntsVersion = 0;
  /** packed ints blocksize */
  blockSize = 0;
}

/** metadata entry for a sorted-set docvalues field */
class SortedSetEntry {
  format = 0;
}

// used for reverse lookup to a small range of blocks
class ReverseTermsIndex implements Accountable {
  termAddresses!: MonotonicBlockPackedReader;
  terms!: PagedBytesReader;

  ramBytesUsed(): number {
    return this.termAddresses.ramBytesUsed() + this.terms.ramBytesUsed();
  }

  getChildResources(): readonly Accountable[] {
    return [Accountables.namedAccountable("term bytes", this.terms), Accountables.namedAccountable("term addresses", this.termAddresses)];
  }

  toString(): string {
    return "ReverseTermsIndex(size=" + this.termAddresses.size() + ")";
  }
}

// in the compressed case, we add a few additional operations for more efficient reverse lookup and enumeration
class CompressedBinaryDocValues extends BinaryDocValues {
  readonly numValues: number;
  readonly numIndexValues: number;
  readonly maxTermLength: number;
  readonly addresses: MonotonicBlockPackedReader;
  readonly data: IndexInput;
  readonly termsEnum_: CompressedBinaryTermsEnum;
  readonly reverseTerms: PagedBytesReader;
  readonly reverseAddresses: MonotonicBlockPackedReader;
  readonly numReverseIndexValues: number;

  constructor(bytes: BinaryEntry, addresses: MonotonicBlockPackedReader, index: ReverseTermsIndex, data: IndexInput) {
    super();
    this.maxTermLength = bytes.maxLength;
    this.numValues = bytes.count;
    this.addresses = addresses;
    this.numIndexValues = addresses.size();
    this.data = data;
    this.reverseTerms = index.terms;
    this.reverseAddresses = index.termAddresses;
    this.numReverseIndexValues = this.reverseAddresses.size();
    this.termsEnum_ = new CompressedBinaryTermsEnum(this, data);
  }

  get(id: number): BytesRef {
    this.termsEnum_.seekExactOrdinal(id);
    return this.termsEnum_.term();
  }

  lookupTerm(key: BytesRef): number {
    switch (this.termsEnum_.seekCeil(key)) {
      case TermsEnumSeekStatus.FOUND:
        return this.termsEnum_.ord();
      case TermsEnumSeekStatus.NOT_FOUND:
        return -this.termsEnum_.ord() - 1;
      default:
        return -this.numValues - 1;
    }
  }

  getTermsEnum(): TermsEnum {
    return new CompressedBinaryTermsEnum(this, this.data.clone());
  }
}

class CompressedBinaryTermsEnum extends TermsEnum {
  private readonly outer: CompressedBinaryDocValues;
  private currentOrd = -1;
  // offset to the start of the current block
  private currentBlockStart = 0;
  private readonly input: IndexInput;
  // delta from currentBlockStart to start of each term
  private readonly offsets = new Int32Array(C.INTERVAL_COUNT);
  private readonly buffer = new Uint8Array(2 * C.INTERVAL_COUNT - 1);

  private readonly termRef: BytesRef;
  private readonly firstTerm: BytesRef;
  private readonly scratch = new BytesRef();

  constructor(outer: CompressedBinaryDocValues, input: IndexInput) {
    super();
    this.outer = outer;
    this.termRef = new BytesRef(outer.maxTermLength);
    this.firstTerm = new BytesRef(outer.maxTermLength);
    this.input = input;
    input.seek(0);
  }

  private readHeader(): void {
    this.firstTerm.length = this.input.readVInt();
    this.input.readBytes(this.firstTerm.bytes, 0, this.firstTerm.length);
    this.input.readBytes(this.buffer, 0, C.INTERVAL_COUNT - 1);
    if (this.buffer[0] === 0xff) {
      this.readShortAddresses();
    } else {
      this.readByteAddresses();
    }
    this.currentBlockStart = this.input.getFilePointer();
  }

  // read single byte addresses: each is delta - 2 (shared prefix byte and length > 0 are both implicit)
  private readByteAddresses(): void {
    let addr = 0;
    for (let i = 1; i < this.offsets.length; i++) {
      addr += 2 + this.buffer[i - 1]!;
      this.offsets[i] = addr;
    }
  }

  // read double byte addresses: each is delta - 2 (shared prefix byte and length > 0 are both implicit)
  private readShortAddresses(): void {
    this.input.readBytes(this.buffer, C.INTERVAL_COUNT - 1, C.INTERVAL_COUNT);
    let addr = 0;
    for (let i = 1; i < this.offsets.length; i++) {
      const x = i << 1;
      const hi = (this.buffer[x - 1]! << 24) >> 24; // Java's byte is signed
      addr += 2 + ((hi << 8) | this.buffer[x]!);
      this.offsets[i] = addr;
    }
  }

  // set term to the first term
  private readFirstTerm(): void {
    this.termRef.length = this.firstTerm.length;
    this.termRef.bytes.set(this.firstTerm.bytes.subarray(this.firstTerm.offset, this.firstTerm.offset + this.termRef.length), 0);
  }

  // read term at offset, delta encoded from first term
  private readTerm(offset: number): void {
    const start = this.input.readByte();
    this.termRef.bytes.set(this.firstTerm.bytes.subarray(this.firstTerm.offset, this.firstTerm.offset + start), 0);
    const suffix = this.offsets[offset]! - this.offsets[offset - 1]! - 1;
    this.input.readBytes(this.termRef.bytes, start, suffix);
    this.termRef.length = start + suffix;
  }

  next(): BytesRef | null {
    this.currentOrd++;
    if (this.currentOrd >= this.outer.numValues) {
      return null;
    } else {
      const offset = this.currentOrd & C.INTERVAL_MASK;
      if (offset === 0) {
        // switch to next block
        this.readHeader();
        this.readFirstTerm();
      } else {
        this.readTerm(offset);
      }
      return this.termRef;
    }
  }

  // binary search reverse index to find smaller range of blocks to search
  private binarySearchIndex(text: BytesRef): number {
    let low = 0;
    let high = this.outer.numReverseIndexValues - 1;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      this.outer.reverseTerms.fill(this.scratch, Number(this.outer.reverseAddresses.get(mid)));
      const cmp = this.scratch.compareTo(text);

      if (cmp < 0) {
        low = mid + 1;
      } else if (cmp > 0) {
        high = mid - 1;
      } else {
        return mid;
      }
    }
    return high;
  }

  // binary search against first term in block range to find term's block
  private binarySearchBlock(text: BytesRef, low: number, high: number): number {
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      this.input.seek(Number(this.outer.addresses.get(mid)));
      this.termRef.length = this.input.readVInt();
      this.input.readBytes(this.termRef.bytes, 0, this.termRef.length);
      const cmp = this.termRef.compareTo(text);

      if (cmp < 0) {
        low = mid + 1;
      } else if (cmp > 0) {
        high = mid - 1;
      } else {
        return mid;
      }
    }
    return high;
  }

  seekCeil(text: BytesRef): TermsEnumSeekStatus {
    // locate block: narrow to block range with index, then search blocks
    let block: number;
    const indexPos = this.binarySearchIndex(text);
    if (indexPos < 0) {
      block = 0;
    } else {
      const low = indexPos * 2 ** C.BLOCK_INTERVAL_SHIFT;
      const high = Math.min(this.outer.numIndexValues - 1, low + C.BLOCK_INTERVAL_MASK);
      block = Math.max(low, this.binarySearchBlock(text, low, high));
    }

    // position before block, then scan to term.
    this.input.seek(Number(this.outer.addresses.get(block)));
    this.currentOrd = block * C.INTERVAL_COUNT - 1;

    while (this.next() !== null) {
      const cmp = this.termRef.compareTo(text);
      if (cmp === 0) {
        return TermsEnumSeekStatus.FOUND;
      } else if (cmp > 0) {
        return TermsEnumSeekStatus.NOT_FOUND;
      }
    }
    return TermsEnumSeekStatus.END;
  }

  /** Java's seekExact(long ord), also used by CompressedBinaryDocValues.get */
  seekExactOrdinal(ord: number): void {
    const block = Math.floor(ord / C.INTERVAL_COUNT);
    if (block !== Math.floor(this.currentOrd / C.INTERVAL_COUNT)) {
      // switch to different block
      this.input.seek(Number(this.outer.addresses.get(block)));
      this.readHeader();
    }

    this.currentOrd = ord;

    const offset = ord & C.INTERVAL_MASK;
    if (offset === 0) {
      this.readFirstTerm();
    } else {
      this.input.seek(this.currentBlockStart + this.offsets[offset - 1]!);
      this.readTerm(offset);
    }
  }

  protected seekExactOrd(ord: number): void {
    this.seekExactOrdinal(ord);
  }

  term(): BytesRef {
    return this.termRef;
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

/** reader for {@link Lucene50DocValuesFormat} */
export class Lucene50DocValuesProducer extends DocValuesProducer {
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
  private readonly reverseIndexInstances = new Map<string, ReverseTermsIndex>();

  private readonly merging: boolean;

  // clone for merge: when merging we don't do any instances.put()s
  constructor(original: Lucene50DocValuesProducer);
  /** expert: instantiates a new reader */
  constructor(state: SegmentReadState, dataCodec: string, dataExtension: string, metaCodec: string, metaExtension: string);
  constructor(a: Lucene50DocValuesProducer | SegmentReadState, dataCodec?: string, dataExtension?: string, metaCodec?: string, metaExtension?: string) {
    super();
    if (a instanceof Lucene50DocValuesProducer) {
      const original = a;
      for (const [k, v] of original.numerics) this.numerics.set(k, v);
      for (const [k, v] of original.binaries) this.binaries.set(k, v);
      for (const [k, v] of original.sortedSets) this.sortedSets.set(k, v);
      for (const [k, v] of original.sortedNumerics) this.sortedNumerics.set(k, v);
      for (const [k, v] of original.ords) this.ords.set(k, v);
      for (const [k, v] of original.ordIndexes) this.ordIndexes.set(k, v);
      this.numFields = original.numFields;
      this.ramBytesUsed_ = original.ramBytesUsed_;
      this.data = original.data.clone();
      this.maxDoc = original.maxDoc;

      for (const [k, v] of original.addressInstances) this.addressInstances.set(k, v);
      for (const [k, v] of original.ordIndexInstances) this.ordIndexInstances.set(k, v);
      for (const [k, v] of original.reverseIndexInstances) this.reverseIndexInstances.set(k, v);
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
        version = CodecUtil.checkIndexHeader(in_, metaCodec!, Lucene50DocValuesFormat.VERSION_START, Lucene50DocValuesFormat.VERSION_CURRENT, state.segmentInfo.getId()!, state.segmentSuffix);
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
      const version2 = CodecUtil.checkIndexHeader(this.data, dataCodec!, Lucene50DocValuesFormat.VERSION_START, Lucene50DocValuesFormat.VERSION_CURRENT, state.segmentInfo.getId()!, state.segmentSuffix);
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

    this.ramBytesUsed_ = 72; // RamUsageEstimator.shallowSizeOfInstance(getClass()) measured on the JVM
  }

  private readSortedField(info: FieldInfo, meta: IndexInput): void {
    // sorted = binary + numeric
    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sorted entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene50DocValuesFormat.BINARY) {
      throw new CorruptIndexException("sorted entry for field: " + info.name + " is corrupt", meta);
    }
    const b = Lucene50DocValuesProducer.readBinaryEntry(meta);
    this.binaries.set(info.name, b);

    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sorted entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene50DocValuesFormat.NUMERIC) {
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
    if (meta.readByte() !== Lucene50DocValuesFormat.BINARY) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    const b = Lucene50DocValuesProducer.readBinaryEntry(meta);
    this.binaries.set(info.name, b);

    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene50DocValuesFormat.NUMERIC) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    const n1 = this.readNumericEntry(meta);
    this.ords.set(info.name, n1);

    if (meta.readVInt() !== info.number) {
      throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
    }
    if (meta.readByte() !== Lucene50DocValuesFormat.NUMERIC) {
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
      if (type === Lucene50DocValuesFormat.NUMERIC) {
        this.numerics.set(info.name, this.readNumericEntry(meta));
      } else if (type === Lucene50DocValuesFormat.BINARY) {
        const b = Lucene50DocValuesProducer.readBinaryEntry(meta);
        this.binaries.set(info.name, b);
      } else if (type === Lucene50DocValuesFormat.SORTED) {
        this.readSortedField(info, meta);
      } else if (type === Lucene50DocValuesFormat.SORTED_SET) {
        const ss = this.readSortedSetEntry(meta);
        this.sortedSets.set(info.name, ss);
        if (ss.format === C.SORTED_WITH_ADDRESSES) {
          this.readSortedSetFieldWithAddresses(info, meta);
        } else if (ss.format === C.SORTED_SINGLE_VALUED) {
          if (meta.readVInt() !== fieldNumber) {
            throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
          }
          if (meta.readByte() !== Lucene50DocValuesFormat.SORTED) {
            throw new CorruptIndexException("sortedset entry for field: " + info.name + " is corrupt", meta);
          }
          this.readSortedField(info, meta);
        } else {
          throw new AssertionError();
        }
      } else if (type === Lucene50DocValuesFormat.SORTED_NUMERIC) {
        const ss = this.readSortedSetEntry(meta);
        this.sortedNumerics.set(info.name, ss);
        if (meta.readVInt() !== fieldNumber) {
          throw new CorruptIndexException("sortednumeric entry for field: " + info.name + " is corrupt", meta);
        }
        if (meta.readByte() !== Lucene50DocValuesFormat.NUMERIC) {
          throw new CorruptIndexException("sortednumeric entry for field: " + info.name + " is corrupt", meta);
        }
        this.numerics.set(info.name, this.readNumericEntry(meta));
        if (ss.format === C.SORTED_WITH_ADDRESSES) {
          if (meta.readVInt() !== fieldNumber) {
            throw new CorruptIndexException("sortednumeric entry for field: " + info.name + " is corrupt", meta);
          }
          if (meta.readByte() !== Lucene50DocValuesFormat.NUMERIC) {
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
      case C.CONST_COMPRESSED:
        entry.minValue = meta.readLong();
        if (entry.count > 2147483647) {
          // currently just a limitation e.g. of bits interface and so on.
          throw new CorruptIndexException("illegal CONST_COMPRESSED count: " + entry.count, meta);
        }
        break;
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
        throw new CorruptIndexException("Unknown format: " + entry.format + ", input=", meta);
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
        entry.addressesOffset = Number(meta.readLong());
        entry.packedIntsVersion = meta.readVInt();
        entry.blockSize = meta.readVInt();
        entry.reverseIndexOffset = Number(meta.readLong());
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
      ...Accountables.namedAccountables("reverse index field", this.reverseIndexInstances),
    ];
  }

  checkIntegrity(): void {
    CodecUtil.checksumEntireFile(this.data);
  }

  override toString(): string {
    return "Lucene50DocValuesProducer(fields=" + this.numFields + ")";
  }

  private getNumericByEntry(entry: NumericEntry): LongValues {
    switch (entry.format) {
      case C.CONST_COMPRESSED: {
        const constant = entry.minValue;
        const live = this.getLiveBits(entry.missingOffset, entry.count);
        return new (class extends LongValuesBase {
          get(index: number): bigint {
            return live.get(index) ? constant : 0n;
          }
        })();
      }
      case C.DELTA_COMPRESSED: {
        const slice = this.data.randomAccessSlice(entry.offset, entry.endOffset - entry.offset);
        const delta = entry.minValue;
        const values = DirectReader.getInstance(slice, entry.bitsPerValue);
        return new (class extends LongValuesBase {
          get(id: number): bigint {
            return wrap64(delta + values.get(id));
          }
        })();
      }
      case C.GCD_COMPRESSED: {
        const slice = this.data.randomAccessSlice(entry.offset, entry.endOffset - entry.offset);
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
        const slice = this.data.randomAccessSlice(entry.offset, entry.endOffset - entry.offset);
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
    const data = this.data.slice("fixed-binary", bytes.offset, bytes.count * bytes.maxLength);

    const term = new BytesRef(bytes.maxLength);
    const buffer = term.bytes;
    const length = (term.length = bytes.maxLength);

    return new (class extends BinaryDocValues {
      constructor() {
        super();
      }
      get(id: number): BytesRef {
        data.seek(id * length);
        data.readBytes(buffer, 0, buffer.length);
        return term;
      }
    })();
  }

  /** returns an address instance for variable-length binary values. */
  private getAddressInstance(field: FieldInfo, bytes: BinaryEntry): MonotonicBlockPackedReader {
    let addresses = this.addressInstances.get(field.name);
    if (addresses === undefined) {
      this.data.seek(bytes.addressesOffset);
      addresses = MonotonicBlockPackedReader.of(this.data, bytes.packedIntsVersion, bytes.blockSize, bytes.count + 1, false);
      if (!this.merging) {
        this.addressInstances.set(field.name, addresses);
        this.ramBytesUsed_ += addresses.ramBytesUsed() + RamUsageEstimator.NUM_BYTES_INT;
      }
    }
    return addresses;
  }

  private getVariableBinary(field: FieldInfo, bytes: BinaryEntry): BinaryDocValues {
    const addresses = this.getAddressInstance(field, bytes);

    const data = this.data.slice("var-binary", bytes.offset, bytes.addressesOffset - bytes.offset);
    const term = new BytesRef(Math.max(0, bytes.maxLength));
    const buffer = term.bytes;

    return new (class extends BinaryDocValues {
      constructor() {
        super();
      }
      get(id: number): BytesRef {
        const startAddress = Number(addresses.get(id));
        const endAddress = Number(addresses.get(id + 1));
        const length = endAddress - startAddress;
        data.seek(startAddress);
        data.readBytes(buffer, 0, length);
        term.length = length;
        return term;
      }
    })();
  }

  /** returns an address instance for prefix-compressed binary values. */
  private getIntervalInstance(field: FieldInfo, bytes: BinaryEntry): MonotonicBlockPackedReader {
    let addresses = this.addressInstances.get(field.name);
    if (addresses === undefined) {
      this.data.seek(bytes.addressesOffset);
      const size = Math.floor((bytes.count + C.INTERVAL_MASK) / C.INTERVAL_COUNT);
      addresses = MonotonicBlockPackedReader.of(this.data, bytes.packedIntsVersion, bytes.blockSize, size, false);
      if (!this.merging) {
        this.addressInstances.set(field.name, addresses);
        this.ramBytesUsed_ += addresses.ramBytesUsed() + RamUsageEstimator.NUM_BYTES_INT;
      }
    }
    return addresses;
  }

  /** returns a reverse lookup instance for prefix-compressed binary values. */
  private getReverseIndexInstance(field: FieldInfo, bytes: BinaryEntry): ReverseTermsIndex {
    let index = this.reverseIndexInstances.get(field.name);
    if (index === undefined) {
      index = new ReverseTermsIndex();
      this.data.seek(bytes.reverseIndexOffset);
      const size = Math.floor((bytes.count + C.REVERSE_INTERVAL_MASK) / C.REVERSE_INTERVAL_COUNT);
      index.termAddresses = MonotonicBlockPackedReader.of(this.data, bytes.packedIntsVersion, bytes.blockSize, size, false);
      const dataSize = Number(this.data.readVLong());
      const pagedBytes = new PagedBytes(15);
      pagedBytes.copy(this.data, dataSize);
      index.terms = pagedBytes.freeze(true);
      if (!this.merging) {
        this.reverseIndexInstances.set(field.name, index);
        this.ramBytesUsed_ += index.ramBytesUsed();
      }
    }
    return index;
  }

  private getCompressedBinary(field: FieldInfo, bytes: BinaryEntry): BinaryDocValues {
    const addresses = this.getIntervalInstance(field, bytes);
    const index = this.getReverseIndexInstance(field, bytes);
    lassert(() => addresses.size() > 0); // we don't have to handle empty case
    const slice = this.data.slice("terms", bytes.offset, bytes.addressesOffset - bytes.offset);
    return new CompressedBinaryDocValues(bytes, addresses, index, slice);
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
  private getOrdIndexInstance(field: FieldInfo, entry: NumericEntry): MonotonicBlockPackedReader {
    let instance = this.ordIndexInstances.get(field.name);
    if (instance === undefined) {
      this.data.seek(entry.offset);
      instance = MonotonicBlockPackedReader.of(this.data, entry.packedIntsVersion, entry.blockSize, entry.count + 1, false);
      if (!this.merging) {
        this.ordIndexInstances.set(field.name, instance);
        this.ramBytesUsed_ += instance.ramBytesUsed() + RamUsageEstimator.NUM_BYTES_INT;
      }
    }
    return instance;
  }

  getSortedNumeric(field: FieldInfo): SortedNumericDocValues {
    const ss = this.sortedNumerics.get(field.name)!;
    const numericEntry = this.numerics.get(field.name)!;
    const values = this.getNumericByEntry(numericEntry);
    if (ss.format === C.SORTED_SINGLE_VALUED) {
      const docsWithField = this.getLiveBits(numericEntry.missingOffset, this.maxDoc);
      return DocValues.singleton(values, docsWithField);
    } else if (ss.format === C.SORTED_WITH_ADDRESSES) {
      const ordIndex = this.getOrdIndexInstance(field, this.ordIndexes.get(field.name)!);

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

    const valueCount = this.binaries.get(field.name)!.count;
    // we keep the byte[]s and list of ords on disk, these could be large
    const binary = this.getBinary(field);
    const ordinals = this.getNumericByEntry(this.ords.get(field.name)!);
    // but the addresses to the ord stream are in RAM
    const ordIndex = this.getOrdIndexInstance(field, this.ordIndexes.get(field.name)!);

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

  private getLiveBits(offset: number, count: number): Bits {
    if (offset === C.ALL_MISSING) {
      return new Bits.MatchNoBits(count);
    } else if (offset === C.ALL_LIVE) {
      return new Bits.MatchAllBits(count);
    } else {
      const length = Math.floor((count + 7) / 8);
      const in_ = this.data.randomAccessSlice(offset, length);
      return {
        get: (index: number): boolean => (in_.readByte(index >> 3) & (1 << (index & 7))) !== 0,
        length: (): number => count,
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
        return this.getLiveBits(be.missingOffset, this.maxDoc);
      }
      case DocValuesType.NUMERIC: {
        const ne = this.numerics.get(field.name)!;
        return this.getLiveBits(ne.missingOffset, this.maxDoc);
      }
      default:
        throw new AssertionError();
    }
  }

  override getMergeInstance(): DocValuesProducer {
    return new Lucene50DocValuesProducer(this);
  }

  close(): void {
    this.data.close();
  }
}
