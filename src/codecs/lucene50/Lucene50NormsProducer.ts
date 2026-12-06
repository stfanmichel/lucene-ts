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

// Port of org.apache.lucene.codecs.lucene50.Lucene50NormsProducer (Lucene 5.2.1).
// Deviations: single-threaded (no synchronized / AtomicLong); the file offset that doubles as the constant value of a
// CONST_COMPRESSED entry is a bigint; JVM-measured shallowSizeOfInstance(Lucene50NormsProducer) = 40.

import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { NumericDocValues } from "../../index/NumericDocValues.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { IOUtils } from "../../util/IOUtils.js";
import { RamUsageEstimator } from "../../util/RamUsageEstimator.js";
import { SparseFixedBitSet } from "../../util/SparseFixedBitSet.js";
import { BlockPackedReader } from "../../util/packed/BlockPackedReader.js";
import { MonotonicBlockPackedReader } from "../../util/packed/MonotonicBlockPackedReader.js";
import { PackedInts } from "../../util/packed/PackedInts.js";
import { CodecUtil } from "../CodecUtil.js";
import { NormsProducer } from "../NormsProducer.js";
import { Lucene50NormsFormat } from "./Lucene50NormsFormat.js";

const DELTA_COMPRESSED = 0;
const TABLE_COMPRESSED = 1;
const CONST_COMPRESSED = 2;
const UNCOMPRESSED = 3;
const INDIRECT = 4;
const PATCHED_BITSET = 5;
const PATCHED_TABLE = 6;

class NormsEntry {
  format = 0;
  offset = 0n;
  count = 0;
  nested: NormsEntry | null = null;
}

/** @internal package-private in Java */
export abstract class Norms extends NumericDocValues implements Accountable {
  protected constructor() {
    super();
  }
  abstract ramBytesUsed(): number;
  abstract getChildResources(): readonly Accountable[];
}

const NO_CHILDREN: readonly Accountable[] = [];

/** Reader for {@link Lucene50NormsFormat} @internal package-private in Java */
export class Lucene50NormsProducer extends NormsProducer {
  // metadata maps (just file pointers and minimal stuff)
  private readonly norms = new Map<string, NormsEntry>();
  private readonly data: IndexInput;

  // ram instances we have already loaded
  /** @internal package-private in Java */
  readonly instances = new Map<string, Norms>();
  private ramBytesUsed_: number;
  private activeCount = 0;
  private readonly maxDoc: number;

  private readonly merging: boolean;

  /**
   * Overloads: (SegmentReadState, dataCodec, dataExtension, metaCodec, metaExtension) / (original) for the merge instance
   * @internal package-private in Java
   */
  constructor(original: Lucene50NormsProducer);
  constructor(state: SegmentReadState, dataCodec: string, dataExtension: string, metaCodec: string, metaExtension: string);
  constructor(a: Lucene50NormsProducer | SegmentReadState, dataCodec?: string, dataExtension?: string, metaCodec?: string, metaExtension?: string) {
    super();
    if (a instanceof Lucene50NormsProducer) {
      const original = a;
      for (const [k, v] of original.norms) this.norms.set(k, v);
      this.data = original.data.clone();
      for (const [k, v] of original.instances) this.instances.set(k, v);
      this.ramBytesUsed_ = original.ramBytesUsed_;
      this.activeCount = original.activeCount;
      this.maxDoc = original.maxDoc;
      this.merging = true;
      return;
    }
    const state = a;
    this.merging = false;
    this.maxDoc = state.segmentInfo.maxDoc();
    const metaName = IndexFileNames.segmentFileName(state.segmentInfo.name, state.segmentSuffix, metaExtension!);
    this.ramBytesUsed_ = 40; // RamUsageEstimator.shallowSizeOfInstance(getClass()) measured on the JVM
    let version = -1;

    // read in the entries from the metadata file.
    const in_ = state.directory.openChecksumInput(metaName, state.context);
    try {
      let priorE: unknown = null;
      try {
        version = CodecUtil.checkIndexHeader(in_, metaCodec!, Lucene50NormsFormat.VERSION_START, Lucene50NormsFormat.VERSION_CURRENT, state.segmentInfo.getId()!, state.segmentSuffix);
        this.readFields(in_, state.fieldInfos);
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(in_, priorE);
      }
    } finally {
      in_.close();
    }

    const dataName = IndexFileNames.segmentFileName(state.segmentInfo.name, state.segmentSuffix, dataExtension!);
    this.data = state.directory.openInput(dataName, state.context);
    let success = false;
    try {
      const version2 = CodecUtil.checkIndexHeader(this.data, dataCodec!, Lucene50NormsFormat.VERSION_START, Lucene50NormsFormat.VERSION_CURRENT, state.segmentInfo.getId()!, state.segmentSuffix);
      if (version !== version2) {
        throw new CorruptIndexException("Format versions mismatch: meta=" + version + ",data=" + version2, this.data);
      }

      // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least verify proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap and can detect some forms of corruption such as file truncation.
      CodecUtil.retrieveChecksum(this.data);

      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(this.data);
      }
    }
  }

  private readFields(meta: IndexInput, infos: FieldInfos): void {
    let fieldNumber = meta.readVInt();
    while (fieldNumber !== -1) {
      const info = infos.fieldInfo(fieldNumber);
      if (info === null) {
        throw new CorruptIndexException("Invalid field number: " + fieldNumber, meta);
      } else if (!info.hasNorms()) {
        throw new CorruptIndexException("Invalid field: " + info.name, meta);
      }
      const entry = this.readEntry(info, meta);
      this.norms.set(info.name, entry);
      fieldNumber = meta.readVInt();
    }
  }

  private readEntry(info: FieldInfo, meta: IndexInput): NormsEntry {
    const entry = new NormsEntry();
    entry.count = meta.readVInt();
    entry.format = meta.readByte();
    entry.offset = meta.readLong();
    switch (entry.format) {
      case CONST_COMPRESSED:
      case UNCOMPRESSED:
      case TABLE_COMPRESSED:
      case DELTA_COMPRESSED:
        break;
      case PATCHED_BITSET:
      case PATCHED_TABLE:
      case INDIRECT:
        if (meta.readVInt() !== info.number) {
          throw new CorruptIndexException("indirect norms entry for field: " + info.name + " is corrupt", meta);
        }
        entry.nested = this.readEntry(info, meta);
        break;
      default:
        throw new CorruptIndexException("Unknown format: " + entry.format, meta);
    }
    return entry;
  }

  getNorms(field: FieldInfo): NumericDocValues {
    let instance = this.instances.get(field.name);
    if (instance === undefined) {
      instance = this.loadNorms(this.norms.get(field.name)!);
      if (!this.merging) {
        this.instances.set(field.name, instance);
        this.activeCount++;
        this.ramBytesUsed_ += instance.ramBytesUsed();
      }
    }
    return instance;
  }

  ramBytesUsed(): number {
    return this.ramBytesUsed_;
  }

  getChildResources(): readonly Accountable[] {
    return Accountables.namedAccountables("field", this.instances);
  }

  checkIntegrity(): void {
    CodecUtil.checksumEntireFile(this.data);
  }

  private loadNorms(entry: NormsEntry): Norms {
    const data = this.data;
    switch (entry.format) {
      case CONST_COMPRESSED: {
        const v = entry.offset;
        return new (class extends Norms {
          constructor() {
            super();
          }
          get(_docID: number): bigint {
            return v;
          }
          ramBytesUsed(): number {
            return 8;
          }
          override toString(): string {
            return "constant";
          }
          getChildResources(): readonly Accountable[] {
            return NO_CHILDREN;
          }
        })();
      }
      case UNCOMPRESSED: {
        data.seek(Number(entry.offset));
        const bytes = new Int8Array(entry.count);
        data.readBytes(new Uint8Array(bytes.buffer), 0, bytes.length);
        return new (class extends Norms {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            return BigInt(bytes[docID]!);
          }
          ramBytesUsed(): number {
            return RamUsageEstimator.sizeOf(bytes);
          }
          override toString(): string {
            return "byte array";
          }
          getChildResources(): readonly Accountable[] {
            return NO_CHILDREN;
          }
        })();
      }
      case DELTA_COMPRESSED: {
        data.seek(Number(entry.offset));
        const packedIntsVersion = data.readVInt();
        const blockSize = data.readVInt();
        const reader = new BlockPackedReader(data, packedIntsVersion, blockSize, entry.count, false);
        return new (class extends Norms {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            return reader.get(docID);
          }
          ramBytesUsed(): number {
            return reader.ramBytesUsed();
          }
          getChildResources(): readonly Accountable[] {
            return [Accountables.namedAccountable("deltas", reader)];
          }
          override toString(): string {
            return "delta compressed";
          }
        })();
      }
      case TABLE_COMPRESSED: {
        data.seek(Number(entry.offset));
        const packedIntsVersion = data.readVInt();
        const formatID = data.readVInt();
        const bitsPerValue = data.readVInt();

        if (bitsPerValue !== 1 && bitsPerValue !== 2 && bitsPerValue !== 4) {
          throw new CorruptIndexException("TABLE_COMPRESSED only supports bpv=1, bpv=2 and bpv=4, got=" + bitsPerValue, data);
        }
        const size = 1 << bitsPerValue;
        const decode = new Int8Array(size);
        const ordsSize = data.readVInt();
        for (let i = 0; i < ordsSize; ++i) {
          decode[i] = data.readByte();
        }
        for (let i = ordsSize; i < size; ++i) {
          decode[i] = 0;
        }

        const ordsReader = PackedInts.getReaderNoHeader(data, PackedInts.Format.byId(formatID), packedIntsVersion, entry.count, bitsPerValue);
        return new (class extends Norms {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            return BigInt(decode[Number(ordsReader.get(docID))]!);
          }
          ramBytesUsed(): number {
            return RamUsageEstimator.sizeOf(decode) + ordsReader.ramBytesUsed();
          }
          getChildResources(): readonly Accountable[] {
            return [Accountables.namedAccountable("ordinals", ordsReader)];
          }
          override toString(): string {
            return "table compressed";
          }
        })();
      }
      case INDIRECT: {
        data.seek(Number(entry.offset));
        const common = data.readLong();
        const packedIntsVersion = data.readVInt();
        const blockSize = data.readVInt();
        const live = MonotonicBlockPackedReader.of(data, packedIntsVersion, blockSize, entry.count, false);
        const nestedInstance = this.loadNorms(entry.nested!);
        const upperBound = entry.count - 1;

        return new (class extends Norms {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            let low = 0;
            let high = upperBound;
            while (low <= high) {
              const mid = (low + high) >>> 1;
              const doc = live.get(mid);
              if (doc < BigInt(docID)) {
                low = mid + 1;
              } else if (doc > BigInt(docID)) {
                high = mid - 1;
              } else {
                return nestedInstance.get(mid);
              }
            }
            return common;
          }
          ramBytesUsed(): number {
            return live.ramBytesUsed() + nestedInstance.ramBytesUsed();
          }
          getChildResources(): readonly Accountable[] {
            return [Accountables.namedAccountable("keys", live), Accountables.namedAccountable("values", nestedInstance)];
          }
          override toString(): string {
            return "indirect";
          }
        })();
      }
      case PATCHED_BITSET: {
        data.seek(Number(entry.offset));
        const common = data.readLong();
        const packedIntsVersion = data.readVInt();
        const blockSize = data.readVInt();
        const live = MonotonicBlockPackedReader.of(data, packedIntsVersion, blockSize, entry.count, true);
        const set = new SparseFixedBitSet(this.maxDoc);
        for (let i = 0; i < live.size(); i++) {
          const doc = Number(live.get(i));
          set.set(doc);
        }
        const nestedInstance = this.loadNorms(entry.nested!);
        return new (class extends Norms {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            if (set.get(docID)) {
              return nestedInstance.get(docID);
            } else {
              return common;
            }
          }
          ramBytesUsed(): number {
            return set.ramBytesUsed() + nestedInstance.ramBytesUsed();
          }
          getChildResources(): readonly Accountable[] {
            return [Accountables.namedAccountable("keys", set), Accountables.namedAccountable("values", nestedInstance)];
          }
          override toString(): string {
            return "patched bitset";
          }
        })();
      }
      case PATCHED_TABLE: {
        data.seek(Number(entry.offset));
        const packedIntsVersion = data.readVInt();
        const formatID = data.readVInt();
        const bitsPerValue = data.readVInt();

        if (bitsPerValue !== 2 && bitsPerValue !== 4) {
          throw new CorruptIndexException("PATCHED_TABLE only supports bpv=2 and bpv=4, got=" + bitsPerValue, data);
        }
        const size = 1 << bitsPerValue;
        const ordsSize = data.readVInt();
        const decode = new Int8Array(ordsSize);
        if (ordsSize + 1 !== size) throw new Error("AssertionError: ordsSize + 1 == size");
        for (let i = 0; i < ordsSize; ++i) {
          decode[i] = data.readByte();
        }

        const ordsReader = PackedInts.getReaderNoHeader(data, PackedInts.Format.byId(formatID), packedIntsVersion, entry.count, bitsPerValue);
        const nestedInstance = this.loadNorms(entry.nested!);
        return new (class extends Norms {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            const ord = Number(ordsReader.get(docID));
            // Java: try { return decode[ord]; } catch (IndexOutOfBoundsException e) { return nestedInstance.get(docID); }
            if (ord < decode.length) {
              return BigInt(decode[ord]!);
            }
            return nestedInstance.get(docID);
          }
          ramBytesUsed(): number {
            return RamUsageEstimator.sizeOf(decode) + ordsReader.ramBytesUsed() + nestedInstance.ramBytesUsed();
          }
          getChildResources(): readonly Accountable[] {
            return [Accountables.namedAccountable("common", ordsReader), Accountables.namedAccountable("uncommon", nestedInstance)];
          }
          override toString(): string {
            return "patched table";
          }
        })();
      }
      default:
        throw new Error("AssertionError");
    }
  }

  close(): void {
    this.data.close();
  }

  override getMergeInstance(): NormsProducer {
    return new Lucene50NormsProducer(this);
  }

  override toString(): string {
    return this.constructor.name + "(fields=" + this.norms.size + ",active=" + this.activeCount + ")";
  }
}
