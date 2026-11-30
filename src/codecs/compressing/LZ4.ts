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

// Port of org.apache.lucene.codecs.compressing.LZ4 (Lucene 5.2.1) -- DECOMPRESSION ONLY.
//
// The compressors (HashTable, HCHashTable, compress, compressHC) belong to the write path and are not ported yet.
// Java's byte[] bounds failures (ArrayIndexOutOfBoundsException) on corrupt input are not mirrored (typed arrays
// ignore out-of-range writes), except that a copy that would not fit throws ArrayIndexOutOfBoundsException.

import { ArrayIndexOutOfBoundsException } from "../../errors.js";
import type { DataInput } from "../../store/DataInput.js";
import { lassert } from "../../util/assertions.js";

/**
 * LZ4 compression and decompression routines.
 * http://code.google.com/p/lz4/ http://fastcompression.blogspot.fr/p/lz4.html
 */
export class LZ4 {
  private constructor() {}

  static readonly MEMORY_USAGE = 14;
  static readonly MIN_MATCH = 4; // minimum length of a match
  static readonly MAX_DISTANCE = 1 << 16; // maximum distance of a reference
  static readonly LAST_LITERALS = 5; // the last 5 bytes must be encoded as literals
  static readonly HASH_LOG_HC = 15; // log size of the dictionary for compressHC
  static readonly HASH_TABLE_SIZE_HC = 1 << LZ4.HASH_LOG_HC;
  static readonly OPTIMAL_ML = 0x0f + 4 - 1; // match length that doesn't require an additional byte

  /**
   * Decompress at least <code>decompressedLen</code> bytes into <code>dest[dOff:]</code>. Please note that
   * <code>dest</code> must be large enough to be able to hold <b>all</b> decompressed data (meaning that you need to
   * know the total decompressed length).
   */
  static decompress(compressed: DataInput, decompressedLen: number, dest: Uint8Array, dOff: number): number {
    const destEnd = dest.length;

    do {
      // literals
      const token = compressed.readByte() & 0xff;
      let literalLen = token >>> 4;

      if (literalLen !== 0) {
        if (literalLen === 0x0f) {
          let len: number;
          while ((len = compressed.readByte()) === 0xff) {
            literalLen += 0xff;
          }
          literalLen += len & 0xff;
        }
        if (dOff + literalLen > destEnd) throw new ArrayIndexOutOfBoundsException("Range [" + dOff + ", " + dOff + " + " + literalLen + ") out of bounds for length " + destEnd);
        compressed.readBytes(dest, dOff, literalLen);
        dOff += literalLen;
      }

      if (dOff >= decompressedLen) {
        break;
      }

      // matches
      const matchDec = (compressed.readByte() & 0xff) | ((compressed.readByte() & 0xff) << 8);
      lassert(() => matchDec > 0);

      let matchLen = token & 0x0f;
      if (matchLen === 0x0f) {
        let len: number;
        while ((len = compressed.readByte()) === 0xff) {
          matchLen += 0xff;
        }
        matchLen += len & 0xff;
      }
      matchLen += LZ4.MIN_MATCH;

      // copying a multiple of 8 bytes can make decompression from 5% to 10% faster
      const fastLen = (matchLen + 7) & ~7;
      if (dOff - matchDec < 0) {
        throw new ArrayIndexOutOfBoundsException("Index " + (dOff - matchDec) + " out of bounds for length " + destEnd);
      }
      if (matchDec < matchLen || dOff + fastLen > destEnd) {
        // overlap -> naive incremental copy
        if (dOff + matchLen > destEnd) {
          throw new ArrayIndexOutOfBoundsException("Index " + destEnd + " out of bounds for length " + destEnd);
        }
        for (let ref = dOff - matchDec, end = dOff + matchLen; dOff < end; ++ref, ++dOff) {
          dest[dOff] = dest[ref]!;
        }
      } else {
        // no overlap -> arraycopy
        dest.copyWithin(dOff, dOff - matchDec, dOff - matchDec + fastLen);
        dOff += matchLen;
      }
    } while (dOff < decompressedLen);

    return dOff;
  }
}
