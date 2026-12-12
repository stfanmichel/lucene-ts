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
// Port of org.apache.lucene.codecs.lucene40.BitVector (Lucene 5.2.1, backward-codecs). Read side only (no write()).
//
// Deviations: Java's byte[] is a Uint8Array (bits are stored unsigned, the bit operations are identical);
// try-with-resources on the checksum input is a try/finally; the constructor taking (Directory, name, context) is the
// static factory BitVector.read; the bit-count assertions are lassert.

import { CodecUtil } from "../CodecUtil.js";
import { ArrayIndexOutOfBoundsException } from "../../errors.js";
import { IndexFormatTooOldException } from "../../index/IndexFormatTooOldException.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import { lassert } from "../../util/assertions.js";
import { BitUtil } from "../../util/BitUtil.js";
import type { MutableBits } from "../../util/MutableBits.js";

/**
 * Bitset for support of 4.x live documents
 * @deprecated only for old 4.x segments
 */
export class BitVector implements MutableBits {
  private static readonly CODEC = "BitVector";

  /** Version before version tracking was added: */
  static readonly VERSION_PRE = -1;
  /** First version: */
  static readonly VERSION_START = 0;
  /** Changed DGaps to encode gaps between cleared bits, not set: */
  static readonly VERSION_DGAPS_CLEARED = 1;
  /** added checksum */
  static readonly VERSION_CHECKSUM = 2;
  /** Increment version to change it: */
  static readonly VERSION_CURRENT = BitVector.VERSION_CHECKSUM;

  private bits: Uint8Array;
  private _size: number;
  private _count: number;
  private version = 0;

  /** Constructs a vector capable of holding <code>n</code> bits, or wraps existing bits: (bits, size). */
  constructor(n: number);
  constructor(bits: Uint8Array, size: number);
  constructor(a: number | Uint8Array, size?: number) {
    if (typeof a === "number") {
      this._size = a;
      this.bits = new Uint8Array(BitVector.getNumBytes(a));
      this._count = 0;
    } else {
      this.bits = a;
      this._size = size!;
      this._count = -1;
    }
  }

  private static getNumBytes(size: number): number {
    let bytesLength = size >>> 3;
    if ((size & 7) !== 0) {
      bytesLength++;
    }
    return bytesLength;
  }

  clone(): BitVector {
    const copyBits = this.bits.slice();
    const clone = new BitVector(copyBits, this._size);
    clone._count = this._count;
    return clone;
  }

  /** Sets the value of <code>bit</code> to one. */
  set(bit: number): void {
    if (bit >= this._size) {
      throw new ArrayIndexOutOfBoundsException("bit=" + bit + " size=" + this._size);
    }
    this.bits[bit >> 3]! |= 1 << (bit & 7);
    this._count = -1;
  }

  /** Sets the value of <code>bit</code> to zero. */
  clear(bit: number): void {
    if (bit >= this._size) {
      throw new ArrayIndexOutOfBoundsException(String(bit));
    }
    this.bits[bit >> 3]! &= ~(1 << (bit & 7));
    this._count = -1;
  }

  /** Returns <code>true</code> if <code>bit</code> is one and <code>false</code> if it is zero. */
  get(bit: number): boolean {
    lassert(
      () => bit >= 0 && bit < this._size,
      () => "bit " + bit + " is out of bounds 0.." + (this._size - 1),
    );
    return (this.bits[bit >> 3]! & (1 << (bit & 7))) !== 0;
  }

  /** Returns the number of bits in this vector.  This is also one greater than the number of the largest valid bit number. */
  size(): number {
    return this._size;
  }

  length(): number {
    return this._size;
  }

  /**
   * Returns the total number of one bits in this vector.  This is efficiently computed and cached, so that, if the
   * vector is not changed, no recomputation is done for repeated calls.
   */
  count(): number {
    // if the vector has been modified
    if (this._count === -1) {
      let c = 0;
      const end = this.bits.length;
      for (let i = 0; i < end; i++) {
        c += BitUtil.bitCount(this.bits[i]!); // sum bits per byte
      }
      this._count = c;
    }
    lassert(
      () => this._count <= this._size,
      () => "count=" + this._count + " size=" + this._size,
    );
    return this._count;
  }

  /** For testing */
  getRecomputedCount(): number {
    let c = 0;
    const end = this.bits.length;
    for (let i = 0; i < end; i++) {
      c += BitUtil.bitCount(this.bits[i]!); // sum bits per byte
    }
    return c;
  }

  getVersion(): number {
    return this.version;
  }

  /** Invert all bits */
  invertAll(): void {
    if (this._count !== -1) {
      this._count = this._size - this._count;
    }
    if (this.bits.length > 0) {
      for (let idx = 0; idx < this.bits.length; idx++) {
        this.bits[idx] = ~this.bits[idx]! & 0xff;
      }
      this.clearUnusedBits();
    }
  }

  private clearUnusedBits(): void {
    // Take care not to invert the "unused" bits in the last byte:
    if (this.bits.length > 0) {
      const lastNBits = this._size & 7;
      if (lastNBits !== 0) {
        const mask = (1 << lastNBits) - 1;
        this.bits[this.bits.length - 1]! &= mask;
      }
    }
  }

  /**
   * Constructs a bit vector from the file <code>name</code> in Directory <code>d</code>, as written by the Java
   * write method (Java: the BitVector(Directory, String, IOContext) constructor).
   */
  static read(d: Directory, name: string, context: IOContext): BitVector {
    const input = d.openChecksumInput(name, context);
    try {
      const bv = new BitVector(0);
      const firstInt = input.readInt();

      if (firstInt === -2) {
        // New format, with full header & version:
        bv.version = CodecUtil.checkHeader(input, BitVector.CODEC, BitVector.VERSION_START, BitVector.VERSION_CURRENT);
        bv._size = input.readInt();
      } else {
        // we started writing full header well before 4.0
        throw new IndexFormatTooOldException(input.toString(), String(firstInt));
      }
      if (bv._size === -1) {
        if (bv.version >= BitVector.VERSION_DGAPS_CLEARED) {
          bv.readClearedDgaps(input);
        } else {
          bv.readSetDgaps(input);
        }
      } else {
        bv.readBits(input);
      }

      if (bv.version < BitVector.VERSION_DGAPS_CLEARED) {
        bv.invertAll();
      }

      if (bv.version >= BitVector.VERSION_CHECKSUM) {
        CodecUtil.checkFooter(input);
      } else {
        CodecUtil.checkEOF(input);
      }
      lassert(() => bv.verifyCount());
      return bv;
    } finally {
      input.close();
    }
  }

  // asserts only
  private verifyCount(): boolean {
    lassert(() => this._count !== -1);
    const countSav = this._count;
    this._count = -1;
    lassert(
      () => countSav === this.count(),
      () => "saved count was " + countSav + " but recomputed count is " + this._count,
    );
    return true;
  }

  /** Read as a bit set */
  private readBits(input: IndexInput): void {
    this._count = input.readInt(); // read count
    this.bits = new Uint8Array(BitVector.getNumBytes(this._size)); // allocate bits
    input.readBytes(this.bits, 0, this.bits.length);
  }

  /** read as a d-gaps list */
  private readSetDgaps(input: IndexInput): void {
    this._size = input.readInt(); // (re)read size
    this._count = input.readInt(); // read count
    this.bits = new Uint8Array(BitVector.getNumBytes(this._size)); // allocate bits
    let last = 0;
    let n = this.count();
    while (n > 0) {
      last += input.readVInt();
      // (Java: bits[last] -> ArrayIndexOutOfBoundsException on corrupt data)
      if (last < 0 || last >= this.bits.length) {
        throw new ArrayIndexOutOfBoundsException("Index " + last + " out of bounds for length " + this.bits.length);
      }
      this.bits[last] = input.readByte();
      n -= BitUtil.bitCount(this.bits[last]!);
      lassert(() => n >= 0);
    }
  }

  /** read as a d-gaps cleared bits list */
  private readClearedDgaps(input: IndexInput): void {
    this._size = input.readInt(); // (re)read size
    this._count = input.readInt(); // read count
    this.bits = new Uint8Array(BitVector.getNumBytes(this._size)); // allocate bits
    this.bits.fill(0xff);
    this.clearUnusedBits();
    let last = 0;
    let numCleared = this.size() - this.count();
    while (numCleared > 0) {
      last += input.readVInt();
      if (last < 0 || last >= this.bits.length) {
        throw new ArrayIndexOutOfBoundsException("Index " + last + " out of bounds for length " + this.bits.length);
      }
      this.bits[last] = input.readByte();
      numCleared -= 8 - BitUtil.bitCount(this.bits[last]!);
      lassert(() => numCleared >= 0 || (last === this.bits.length - 1 && numCleared === -(8 - (this._size & 7))));
    }
  }
}
