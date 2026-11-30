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

// Port of org.apache.lucene.codecs.compressing.CompressionMode (Lucene 5.2.1) -- READ SIDE.
//
// Deviations:
//  - newCompressor() (LZ4 fast/high compressors, Deflater) is the write path and throws UnsupportedOperationException.
//  - DEFLATE decompression uses node:zlib (raw inflate) instead of java.util.zip.Inflater. On a damaged stream the
//    exception can differ from Java's (e.g. zlib's DataFormatException message is wrapped in an IOException like in
//    Java, but "needsInput"/"needsDict" states are derived from what node reports).

import { constants, inflateRawSync } from "node:zlib";
import { IOException, UnsupportedOperationException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { DataInput } from "../../store/DataInput.js";
import { ArrayUtil } from "../../util/ArrayUtil.js";
import { BytesRef } from "../../util/BytesRef.js";
import { lassert } from "../../util/assertions.js";
import { Decompressor } from "./Decompressor.js";
import { LZ4 } from "./LZ4.js";

/** A compression mode. Tells how much effort should be spent on compression and decompression of stored fields. */
export abstract class CompressionMode {
  /** Sole constructor. */
  protected constructor() {}

  /** Create a new {@link Decompressor} instance. */
  abstract newDecompressor(): Decompressor;

  /** Create a new Compressor instance (write path: not ported yet). */
  newCompressor(): never {
    throw new UnsupportedOperationException("compression is not ported yet (read path only)");
  }

  /**
   * A compression mode that trades compression ratio for speed. Although the compression ratio might remain high,
   * compression and decompression are very fast. Use this mode with indices that have a high update rate but should
   * be able to load documents from disk quickly.
   */
  static FAST: CompressionMode;

  /**
   * A compression mode that trades speed for compression ratio. Although compression and decompression might be slow,
   * this compression mode should provide a good compression ratio. This mode might be interesting if/when your index
   * size is much bigger than your OS cache.
   */
  static HIGH_COMPRESSION: CompressionMode;

  /**
   * This compression mode is similar to {@link FAST} but it spends more time compressing in order to improve the
   * compression ratio. This compression mode is best used with indices that have a low update rate but should be able
   * to load documents from disk quickly.
   */
  static FAST_DECOMPRESSION: CompressionMode;
}

const LZ4_DECOMPRESSOR: Decompressor = new (class extends Decompressor {
  constructor() {
    super();
  }

  decompress(input: DataInput, originalLength: number, offset: number, length: number, bytes: BytesRef): void {
    lassert(() => offset + length <= originalLength);
    // add 7 padding bytes, this is not necessary but can help decompression run faster
    if (bytes.bytes.length < originalLength + 7) {
      bytes.bytes = new Uint8Array(ArrayUtil.oversize(originalLength + 7, 1));
    }
    const decompressedLength = LZ4.decompress(input, offset + length, bytes.bytes, 0);
    if (decompressedLength > originalLength) {
      throw new CorruptIndexException("Corrupted: lengths mismatch: " + decompressedLength + " > " + originalLength, input);
    }
    bytes.offset = offset;
    bytes.length = length;
  }

  clone(): Decompressor {
    return this;
  }
})();

class DeflateDecompressor extends Decompressor {
  compressed: Uint8Array;

  constructor() {
    super();
    this.compressed = new Uint8Array(0);
  }

  decompress(input: DataInput, originalLength: number, offset: number, length: number, bytes: BytesRef): void {
    lassert(() => offset + length <= originalLength);
    if (length === 0) {
      bytes.length = 0;
      return;
    }
    const compressedLength = input.readVInt();
    // pad with extra "dummy byte": see javadocs for using Inflater(true)
    // we do it for compliance, but it's unnecessary for years in java.
    const paddedLength = compressedLength + 1;
    this.compressed = ArrayUtil.grow(this.compressed, paddedLength);
    input.readBytes(this.compressed, 0, compressedLength);
    this.compressed[compressedLength] = 0; // explicitly set dummy byte to 0

    bytes.offset = bytes.length = 0;
    bytes.bytes = ArrayUtil.grow(bytes.bytes, originalLength);
    let out: Buffer;
    try {
      out = inflateRawSync(this.compressed.subarray(0, paddedLength), { maxOutputLength: Math.max(originalLength + 1, 1) });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "Z_BUF_ERROR") {
        // truncated stream: Java's Inflater returns what it could decode, finished() is false. needsInput() is true
        // unless the output buffer (originalLength bytes) was filled first, which leaves input unconsumed.
        let decoded = 0;
        try {
          decoded = inflateRawSync(this.compressed.subarray(0, paddedLength), {
            finishFlush: constants.Z_SYNC_FLUSH,
            maxOutputLength: Math.max(originalLength + 1, 1),
          }).length;
        } catch {
          decoded = originalLength; // more than originalLength bytes: the buffer was full
        }
        throw new CorruptIndexException("Invalid decoder state: needsInput=" + (decoded < originalLength) + ", needsDict=false", input);
      }
      if (code === "ERR_BUFFER_TOO_LARGE") {
        // more data than originalLength: Java's inflate stops at originalLength, finished() is false
        throw new CorruptIndexException("Invalid decoder state: needsInput=false, needsDict=false", input);
      }
      // java.util.zip.DataFormatException(message) wrapped by new IOException(e): message "java.util.zip.DataFormatException: ..."
      throw new IOException("java.util.zip.DataFormatException: " + (e as Error).message);
    }
    bytes.bytes.set(out.subarray(0, Math.min(out.length, originalLength)), 0);
    bytes.length = out.length;
    if (bytes.length !== originalLength) {
      throw new CorruptIndexException("Lengths mismatch: " + bytes.length + " != " + originalLength, input);
    }
    bytes.offset = offset;
    bytes.length = length;
  }

  clone(): Decompressor {
    return new DeflateDecompressor();
  }
}

CompressionMode.FAST = new (class extends CompressionMode {
  constructor() {
    super();
  }
  newDecompressor(): Decompressor {
    return LZ4_DECOMPRESSOR;
  }
  override toString(): string {
    return "FAST";
  }
})();

CompressionMode.HIGH_COMPRESSION = new (class extends CompressionMode {
  constructor() {
    super();
  }
  newDecompressor(): Decompressor {
    return new DeflateDecompressor();
  }
  override toString(): string {
    return "HIGH_COMPRESSION";
  }
})();

CompressionMode.FAST_DECOMPRESSION = new (class extends CompressionMode {
  constructor() {
    super();
  }
  newDecompressor(): Decompressor {
    return LZ4_DECOMPRESSOR;
  }
  override toString(): string {
    return "FAST_DECOMPRESSION";
  }
})();
