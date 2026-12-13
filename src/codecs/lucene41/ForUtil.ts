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

// Port of org.apache.lucene.codecs.lucene41.ForUtil (Lucene 5.2.1 backward-codecs) -- READ SIDE (the writing constructor, writeBlock and
// the encoders are not ported).
// Deviation: decoded blocks are Int32Array and encoded blocks Uint8Array.

import { ArrayIndexOutOfBoundsException } from "../../errors.js";
import type { DataInput } from "../../store/DataInput.js";
import type { IndexInput } from "../../store/IndexInput.js";
import { lassert } from "../../util/assertions.js";
import { PackedInts } from "../../util/packed/PackedInts.js";
import type { PackedIntsDecoder, PackedIntsFormat } from "../../util/packed/PackedInts.js";

const BLOCK_SIZE = 128; // Lucene41PostingsFormat.BLOCK_SIZE (kept local to avoid an evaluation-order cycle)

/**
 * Encode all values in normal area with fixed bit width, which is determined by the max value in this block.
 */
export class ForUtil {
  /** Special number of bits per value used whenever all values to encode are equal. */
  private static readonly ALL_VALUES_EQUAL = 0;

  /** Upper limit of the number of bytes that might be required to stored <code>BLOCK_SIZE</code> encoded values. */
  static readonly MAX_ENCODED_SIZE = BLOCK_SIZE * 4;

  /** Upper limit of the number of values that might be decoded in a single call to {@link readBlock}. */
  static readonly MAX_DATA_SIZE: number = ForUtil.computeMaxDataSize();

  private static computeMaxDataSize(): number {
    let maxDataSize = 0;
    for (let version = PackedInts.VERSION_START; version <= PackedInts.VERSION_CURRENT; version++) {
      for (const format of PackedInts.Format.values()) {
        for (let bpv = 1; bpv <= 32; ++bpv) {
          if (!format.isSupported(bpv)) {
            continue;
          }
          const decoder = PackedInts.getDecoder(format, version, bpv);
          const iterations = ForUtil.computeIterations(decoder);
          maxDataSize = Math.max(maxDataSize, iterations * decoder.byteValueCount());
        }
      }
    }
    return maxDataSize;
  }

  /** Compute the number of iterations required to decode <code>BLOCK_SIZE</code> values with the provided {@link PackedIntsDecoder}. */
  private static computeIterations(decoder: PackedIntsDecoder): number {
    return Math.ceil(Math.fround(BLOCK_SIZE / decoder.byteValueCount()));
  }

  /** Compute the number of bytes required to encode a block of values that require <code>bitsPerValue</code> bits per value with format <code>format</code>. */
  private static encodedSize(format: PackedIntsFormat, packedIntsVersion: number, bitsPerValue: number): number {
    const byteCount = format.byteCount(packedIntsVersion, BLOCK_SIZE, bitsPerValue);
    lassert(() => byteCount >= 0 && byteCount <= 2147483647, () => String(byteCount));
    return byteCount;
  }

  private readonly encodedSizes: number[];
  private readonly decoders: (PackedIntsDecoder | null)[];
  private readonly iterations: number[];

  /** Restore a {@link ForUtil} from a {@link DataInput}. */
  constructor(input: DataInput) {
    const packedIntsVersion = input.readVInt();
    PackedInts.checkVersion(packedIntsVersion);
    this.encodedSizes = new Array<number>(33).fill(0);
    this.decoders = new Array<PackedIntsDecoder | null>(33).fill(null);
    this.iterations = new Array<number>(33).fill(0);

    for (let bpv = 1; bpv <= 32; ++bpv) {
      const code = input.readVInt();
      const formatId = code >>> 5;
      const bitsPerValue = (code & 31) + 1;

      const format = PackedInts.Format.byId(formatId);
      lassert(() => format.isSupported(bitsPerValue));
      this.encodedSizes[bpv] = ForUtil.encodedSize(format, packedIntsVersion, bitsPerValue);
      this.decoders[bpv] = PackedInts.getDecoder(format, packedIntsVersion, bitsPerValue);
      this.iterations[bpv] = ForUtil.computeIterations(this.decoders[bpv]!);
    }
  }

  /**
   * Read the next block of data (<code>For</code> format).
   * @param input the input to use to read data
   * @param encoded a buffer that can be used to store encoded data
   * @param decoded where to write decoded data
   */
  readBlock(input: IndexInput, encoded: Uint8Array, decoded: Int32Array): void {
    const numBits = (input.readByte() << 24) >> 24; // Java byte is signed
    lassert(() => numBits <= 32, () => String(numBits));

    if (numBits === ForUtil.ALL_VALUES_EQUAL) {
      const value = input.readVInt();
      decoded.fill(value, 0, BLOCK_SIZE);
      return;
    }

    if (numBits < 0) {
      throw new ArrayIndexOutOfBoundsException("Index " + numBits + " out of bounds for length " + this.encodedSizes.length);
    }
    const encodedSize = this.encodedSizes[numBits]!;
    input.readBytes(encoded, 0, encodedSize);

    const decoder = this.decoders[numBits]!;
    const iters = this.iterations[numBits]!;
    lassert(() => iters * decoder.byteValueCount() >= BLOCK_SIZE);

    decoder.decode(encoded, 0, decoded, 0, iters);
  }

  /** Skip the next block of data. */
  skipBlock(input: IndexInput): void {
    const numBits = (input.readByte() << 24) >> 24; // Java byte is signed
    if (numBits === ForUtil.ALL_VALUES_EQUAL) {
      input.readVInt();
      return;
    }
    lassert(() => numBits > 0 && numBits <= 32, () => String(numBits));
    const encodedSize = this.encodedSizes[numBits]!;
    input.seek(input.getFilePointer() + encodedSize);
  }
}

