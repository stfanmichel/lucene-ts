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

// Port of org.apache.lucene.codecs.compressing.CompressingStoredFieldsIndexReader (Lucene 5.2.1).
//
// Deviation: startPointers/avgChunkSizes (long[] in Java) are number[] (file pointers and sizes); packed deltas are
// read as bigint and zig-zag decoded as bigint, then narrowed like Java's (int)/(long) casts.

import { ArrayIndexOutOfBoundsException, IllegalArgumentException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { BitUtil } from "../../util/BitUtil.js";
import { PackedInts, type PackedIntsReader } from "../../util/packed/PackedInts.js";
import { RamUsageEstimator } from "../../util/RamUsageEstimator.js";

/** Java array access: an out-of-range index (corrupt data) is an ArrayIndexOutOfBoundsException. */
function at<T>(a: ArrayLike<T>, i: number): T {
  if (i < 0 || i >= a.length) throw new ArrayIndexOutOfBoundsException("Index " + i + " out of bounds for length " + a.length);
  return a[i]!;
}

/** Random-access reader for CompressingStoredFieldsIndexWriter. */
export class CompressingStoredFieldsIndexReader implements Accountable {
  // shallowSizeOfInstance(CompressingStoredFieldsIndexReader) on a 64-bit JVM with compressed oops
  private static readonly BASE_RAM_BYTES_USED = 40;

  readonly maxDoc: number;
  readonly docBases: number[];
  readonly startPointers: number[];
  readonly avgChunkDocs: number[];
  readonly avgChunkSizes: number[];
  readonly docBasesDeltas: PackedIntsReader[]; // delta from the avg
  readonly startPointersDeltas: PackedIntsReader[]; // delta from the avg

  /** @internal package-private in Java */
  constructor(fieldsIndexIn: IndexInput, si: SegmentInfo) {
    this.maxDoc = si.maxDoc();
    const docBases: number[] = [];
    const startPointers: number[] = [];
    const avgChunkDocs: number[] = [];
    const avgChunkSizes: number[] = [];
    const docBasesDeltas: PackedIntsReader[] = [];
    const startPointersDeltas: PackedIntsReader[] = [];

    const packedIntsVersion = fieldsIndexIn.readVInt();

    let blockCount = 0;

    for (;;) {
      const numChunks = fieldsIndexIn.readVInt();
      if (numChunks === 0) {
        break;
      }
      // doc bases
      docBases[blockCount] = fieldsIndexIn.readVInt();
      avgChunkDocs[blockCount] = fieldsIndexIn.readVInt();
      const bitsPerDocBase = fieldsIndexIn.readVInt();
      if (bitsPerDocBase > 32) {
        throw new CorruptIndexException("Corrupted bitsPerDocBase: " + bitsPerDocBase, fieldsIndexIn);
      }
      docBasesDeltas[blockCount] = PackedInts.getReaderNoHeader(fieldsIndexIn, PackedInts.Format.PACKED, packedIntsVersion, numChunks, bitsPerDocBase);

      // start pointers
      startPointers[blockCount] = Number(fieldsIndexIn.readVLong());
      avgChunkSizes[blockCount] = Number(fieldsIndexIn.readVLong());
      const bitsPerStartPointer = fieldsIndexIn.readVInt();
      if (bitsPerStartPointer > 64) {
        throw new CorruptIndexException("Corrupted bitsPerStartPointer: " + bitsPerStartPointer, fieldsIndexIn);
      }
      startPointersDeltas[blockCount] = PackedInts.getReaderNoHeader(fieldsIndexIn, PackedInts.Format.PACKED, packedIntsVersion, numChunks, bitsPerStartPointer);

      ++blockCount;
    }

    this.docBases = docBases;
    this.startPointers = startPointers;
    this.avgChunkDocs = avgChunkDocs;
    this.avgChunkSizes = avgChunkSizes;
    this.docBasesDeltas = docBasesDeltas;
    this.startPointersDeltas = startPointersDeltas;
  }

  private block(docID: number): number {
    let lo = 0;
    let hi = this.docBases.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const midValue = this.docBases[mid]!;
      if (midValue === docID) {
        return mid;
      } else if (midValue < docID) {
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return hi;
  }

  private relativeDocBase(block: number, relativeChunk: number): number {
    const expected = Math.imul(at(this.avgChunkDocs, block), relativeChunk);
    const delta = BitUtil.zigZagDecode(at(this.docBasesDeltas, block).get(relativeChunk));
    return (expected + Number(BigInt.asIntN(32, delta))) | 0;
  }

  private relativeStartPointer(block: number, relativeChunk: number): number {
    const expected = at(this.avgChunkSizes, block) * relativeChunk;
    const delta = BitUtil.zigZagDecode(at(this.startPointersDeltas, block).get(relativeChunk));
    return expected + Number(delta);
  }

  private relativeChunk(block: number, relativeDoc: number): number {
    let lo = 0;
    let hi = at(this.docBasesDeltas, block).size() - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const midValue = this.relativeDocBase(block, mid);
      if (midValue === relativeDoc) {
        return mid;
      } else if (midValue < relativeDoc) {
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return hi;
  }

  /** @internal package-private in Java */
  getStartPointer(docID: number): number {
    if (docID < 0 || docID >= this.maxDoc) {
      throw new IllegalArgumentException("docID out of range [0-" + this.maxDoc + "]: " + docID);
    }
    const block = this.block(docID);
    const relativeChunk = this.relativeChunk(block, docID - at(this.docBases, block));
    return at(this.startPointers, block) + this.relativeStartPointer(block, relativeChunk);
  }

  clone(): CompressingStoredFieldsIndexReader {
    return this;
  }

  ramBytesUsed(): number {
    let res = CompressingStoredFieldsIndexReader.BASE_RAM_BYTES_USED;

    res += RamUsageEstimator.shallowSizeOf(this.docBasesDeltas);
    for (const r of this.docBasesDeltas) {
      res += r.ramBytesUsed();
    }
    res += RamUsageEstimator.shallowSizeOf(this.startPointersDeltas);
    for (const r of this.startPointersDeltas) {
      res += r.ramBytesUsed();
    }

    res += RamUsageEstimator.sizeOf(Int32Array.from(this.docBases));
    res += RamUsageEstimator.sizeOf(BigInt64Array.from(this.startPointers, (x) => BigInt(x)));
    res += RamUsageEstimator.sizeOf(Int32Array.from(this.avgChunkDocs));
    res += RamUsageEstimator.sizeOf(BigInt64Array.from(this.avgChunkSizes, (x) => BigInt(x)));

    return res;
  }

  getChildResources(): readonly Accountable[] {
    const resources: Accountable[] = [];

    let docBaseDeltaBytes = RamUsageEstimator.shallowSizeOf(this.docBasesDeltas);
    for (const r of this.docBasesDeltas) {
      docBaseDeltaBytes += r.ramBytesUsed();
    }
    resources.push(Accountables.namedAccountable("doc base deltas", docBaseDeltaBytes));

    let startPointerDeltaBytes = RamUsageEstimator.shallowSizeOf(this.startPointersDeltas);
    for (const r of this.startPointersDeltas) {
      startPointerDeltaBytes += r.ramBytesUsed();
    }
    resources.push(Accountables.namedAccountable("start pointer deltas", startPointerDeltaBytes));

    return resources;
  }

  toString(): string {
    return "CompressingStoredFieldsIndexReader(blocks=" + this.docBases.length + ")";
  }
}
