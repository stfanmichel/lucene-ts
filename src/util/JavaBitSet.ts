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

// Minimal port of java.util.BitSet (only what util.automaton needs). Bits are stored in 32-bit words.

/** Growable bit set with java.util.BitSet semantics (indexes >= size() read as false; set() grows). */
export class JavaBitSet {
  private words: Int32Array;

  constructor(nbits = 64) {
    this.words = new Int32Array(Math.max(1, (nbits + 31) >>> 5));
  }

  private ensure(wordIndex: number): void {
    if (wordIndex >= this.words.length) {
      const n = new Int32Array(Math.max(this.words.length * 2, wordIndex + 1));
      n.set(this.words);
      this.words = n;
    }
  }

  get(i: number): boolean {
    const w = i >>> 5;
    return w < this.words.length && (this.words[w]! & (1 << (i & 31))) !== 0;
  }

  set(i: number, value = true): void {
    if (value) {
      const w = i >>> 5;
      this.ensure(w);
      this.words[w] = this.words[w]! | (1 << (i & 31));
    } else {
      this.clear(i);
    }
  }

  clear(i: number): void {
    const w = i >>> 5;
    if (w < this.words.length) {
      this.words[w] = this.words[w]! & ~(1 << (i & 31));
    }
  }

  /** Index of the first set bit at or after <code>from</code>, or -1. */
  nextSetBit(from: number): number {
    let w = from >>> 5;
    if (w >= this.words.length) return -1;
    let word = this.words[w]! & (-1 << (from & 31));
    for (;;) {
      if (word !== 0) {
        return (w << 5) + (31 - Math.clz32(word & -word));
      }
      if (++w === this.words.length) return -1;
      word = this.words[w]!;
    }
  }

  cardinality(): number {
    let c = 0;
    for (let i = 0; i < this.words.length; i++) {
      let v = this.words[i]!;
      v = v - ((v >>> 1) & 0x55555555);
      v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
      c += (Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24) | 0;
    }
    return c;
  }

  isEmpty(): boolean {
    for (let i = 0; i < this.words.length; i++) if (this.words[i] !== 0) return false;
    return true;
  }

  /** this &= other */
  and(other: JavaBitSet): void {
    for (let i = 0; i < this.words.length; i++) {
      this.words[i] = this.words[i]! & (i < other.words.length ? other.words[i]! : 0);
    }
  }

  /** this &= ~other */
  andNot(other: JavaBitSet): void {
    const n = Math.min(this.words.length, other.words.length);
    for (let i = 0; i < n; i++) this.words[i] = this.words[i]! & ~other.words[i]!;
  }

  /** this |= other */
  or(other: JavaBitSet): void {
    this.ensure(other.words.length - 1);
    for (let i = 0; i < other.words.length; i++) this.words[i] = this.words[i]! | other.words[i]!;
  }

  /** clear all bits (java.util.BitSet.clear()) */
  clear0(): void {
    this.words.fill(0);
  }

  /** Number of bits of space actually in use (multiple of 64 in Java). */
  size(): number {
    return ((this.words.length + 1) >>> 1) * 64;
  }

  toString(): string {
    const parts: number[] = [];
    for (let i = this.nextSetBit(0); i >= 0; i = this.nextSetBit(i + 1)) parts.push(i);
    return "{" + parts.join(", ") + "}";
  }
}
