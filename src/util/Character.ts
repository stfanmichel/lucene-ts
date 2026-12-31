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

// Subset of java.lang.Character used by the analysis port.
// Deviations: char[] is a Uint16Array; a "CharSequence" is a JS string; case mapping uses the simple (1:1) mapping like Java,
// derived from the JS engine's Unicode tables (which may be newer than Java 8's Unicode 6.2).

import { IndexOutOfBoundsException } from "../errors.js";

export const MIN_SUPPLEMENTARY_CODE_POINT = 0x10000;
export const MAX_CODE_POINT = 0x10ffff;
export const MIN_HIGH_SURROGATE = 0xd800;
export const MAX_HIGH_SURROGATE = 0xdbff;
export const MIN_LOW_SURROGATE = 0xdc00;
export const MAX_LOW_SURROGATE = 0xdfff;

const RE_LETTER = /^\p{L}$/u;
const RE_DIGIT = /^\p{Nd}$/u;
const RE_LOWER = /^\p{Ll}$/u;
const RE_UPPER = /^\p{Lu}$/u;

function isValid(cp: number): boolean {
  return cp >= 0 && cp <= MAX_CODE_POINT;
}

export const Character = {
  MIN_SUPPLEMENTARY_CODE_POINT,
  MAX_CODE_POINT,

  isHighSurrogate(ch: number): boolean {
    return ch >= MIN_HIGH_SURROGATE && ch <= MAX_HIGH_SURROGATE;
  },
  isLowSurrogate(ch: number): boolean {
    return ch >= MIN_LOW_SURROGATE && ch <= MAX_LOW_SURROGATE;
  },
  isSurrogatePair(high: number, low: number): boolean {
    return Character.isHighSurrogate(high) && Character.isLowSurrogate(low);
  },
  isSupplementaryCodePoint(cp: number): boolean {
    return cp >= MIN_SUPPLEMENTARY_CODE_POINT && cp <= MAX_CODE_POINT;
  },
  isBmpCodePoint(cp: number): boolean {
    return cp >>> 16 === 0;
  },
  charCount(cp: number): number {
    return cp >= MIN_SUPPLEMENTARY_CODE_POINT ? 2 : 1;
  },
  toCodePoint(high: number, low: number): number {
    return ((high - MIN_HIGH_SURROGATE) << 10) + (low - MIN_LOW_SURROGATE) + MIN_SUPPLEMENTARY_CODE_POINT;
  },
  highSurrogate(cp: number): number {
    return (cp >>> 10) + (MIN_HIGH_SURROGATE - (MIN_SUPPLEMENTARY_CODE_POINT >>> 10));
  },
  lowSurrogate(cp: number): number {
    return (cp & 0x3ff) + MIN_LOW_SURROGATE;
  },

  /** Character.codePointAt(CharSequence, int) (string) or codePointAt(char[], index, limit) (Uint16Array). */
  codePointAt(seq: string | Uint16Array, index: number, limit?: number): number {
    if (typeof seq === "string") {
      if (index < 0 || index >= seq.length) throw new IndexOutOfBoundsException(String(index));
      const c1 = seq.charCodeAt(index);
      if (Character.isHighSurrogate(c1) && ++index < seq.length) {
        const c2 = seq.charCodeAt(index);
        if (Character.isLowSurrogate(c2)) return Character.toCodePoint(c1, c2);
      }
      return c1;
    }
    const lim = limit === undefined ? seq.length : limit;
    if (index >= lim || index < 0 || lim > seq.length) throw new IndexOutOfBoundsException(String(index));
    const c1 = seq[index]!;
    if (Character.isHighSurrogate(c1) && ++index < lim) {
      const c2 = seq[index]!;
      if (Character.isLowSurrogate(c2)) return Character.toCodePoint(c1, c2);
    }
    return c1;
  },

  /** Character.codePointBefore(char[], index, start) */
  codePointBefore(seq: string | Uint16Array, index: number, start = 0): number {
    const at = (i: number): number => (typeof seq === "string" ? seq.charCodeAt(i) : seq[i]!);
    const len = typeof seq === "string" ? seq.length : seq.length;
    if (index <= start || index > len) throw new IndexOutOfBoundsException(String(index));
    const c2 = at(--index);
    if (Character.isLowSurrogate(c2) && index > start) {
      const c1 = at(--index + 0);
      if (Character.isHighSurrogate(c1)) return Character.toCodePoint(c1, c2);
    }
    return c2;
  },

  /** Character.toChars(cp, dst, dstIndex): writes the UTF-16 form, returns the number of chars written. */
  toChars(cp: number, dst: Uint16Array, dstIndex: number): number {
    if (!isValid(cp)) throw new IndexOutOfBoundsException(`Not a valid Unicode code point: 0x${cp.toString(16)}`);
    if (cp >= MIN_SUPPLEMENTARY_CODE_POINT) {
      dst[dstIndex + 1] = Character.lowSurrogate(cp);
      dst[dstIndex] = Character.highSurrogate(cp);
      return 2;
    }
    dst[dstIndex] = cp;
    return 1;
  },

  /** Character.codePointCount(CharSequence, begin, end) / (char[], offset, count) — pass (seq, begin, end) for strings, (arr, offset, count) for arrays. */
  codePointCount(seq: string | Uint16Array, a: number, b: number): number {
    let begin: number;
    let end: number;
    if (typeof seq === "string") {
      begin = a;
      end = b;
      if (begin < 0 || end > seq.length || begin > end) throw new IndexOutOfBoundsException();
    } else {
      begin = a;
      end = a + b;
      if (b < 0 || a < 0 || end > seq.length) throw new IndexOutOfBoundsException();
    }
    const at = (i: number): number => (typeof seq === "string" ? seq.charCodeAt(i) : seq[i]!);
    let n = end - begin;
    for (let i = begin; i < end; ) {
      if (Character.isHighSurrogate(at(i++)) && i < end && Character.isLowSurrogate(at(i))) {
        n--;
        i++;
      }
    }
    return n;
  },

  /** Character.offsetByCodePoints(char[] a, start, count, index, codePointOffset) */
  offsetByCodePoints(a: Uint16Array, start: number, count: number, index: number, codePointOffset: number): number {
    if (count > a.length - start || start < 0 || count < 0 || index < start || index > start + count) throw new IndexOutOfBoundsException();
    let x = index;
    if (codePointOffset >= 0) {
      const limit = start + count;
      let i = 0;
      for (; x < limit && i < codePointOffset; i++) {
        if (Character.isHighSurrogate(a[x++]!) && x < limit && Character.isLowSurrogate(a[x]!)) x++;
      }
      if (i < codePointOffset) throw new IndexOutOfBoundsException();
    } else {
      let i = codePointOffset;
      for (; x > start && i < 0; i++) {
        if (Character.isLowSurrogate(a[--x]!) && x > start && Character.isHighSurrogate(a[x - 1]!)) x--;
      }
      if (i < 0) throw new IndexOutOfBoundsException();
    }
    return x;
  },

  /** Simple (1:1) lower-case mapping of a code point, like Character.toLowerCase(int). */
  toLowerCase(cp: number): number {
    if (cp < 0x80) return cp >= 0x41 && cp <= 0x5a ? cp + 32 : cp;
    if (cp === 0x130) return 0x69;
    if (!isValid(cp)) return cp;
    const m = String.fromCodePoint(cp).toLowerCase();
    const r = m.codePointAt(0)!;
    return m.length === (r >= 0x10000 ? 2 : 1) ? r : cp;
  },

  /** Simple (1:1) upper-case mapping of a code point, like Character.toUpperCase(int). */
  toUpperCase(cp: number): number {
    if (cp < 0x80) return cp >= 0x61 && cp <= 0x7a ? cp - 32 : cp;
    if (!isValid(cp)) return cp;
    const m = String.fromCodePoint(cp).toUpperCase();
    const r = m.codePointAt(0)!;
    return m.length === (r >= 0x10000 ? 2 : 1) ? r : cp;
  },

  isLetter(cp: number): boolean {
    return isValid(cp) && RE_LETTER.test(String.fromCodePoint(cp));
  },
  isDigit(cp: number): boolean {
    return isValid(cp) && RE_DIGIT.test(String.fromCodePoint(cp));
  },
  isLetterOrDigit(cp: number): boolean {
    return Character.isLetter(cp) || Character.isDigit(cp);
  },
  isLowerCase(cp: number): boolean {
    return isValid(cp) && RE_LOWER.test(String.fromCodePoint(cp));
  },
  isUpperCase(cp: number): boolean {
    return isValid(cp) && RE_UPPER.test(String.fromCodePoint(cp));
  },
  /** Character.isWhitespace(int): Unicode space separators except the no-break ones, plus ASCII control separators. */
  isWhitespace(cp: number): boolean {
    if (cp <= 0x20) return cp === 0x20 || (cp >= 0x09 && cp <= 0x0d) || (cp >= 0x1c && cp <= 0x1f);
    if (cp < 0x1680) return false;
    if (cp === 0x00a0 || cp === 0x2007 || cp === 0x202f) return false;
    return cp === 0x1680 || (cp >= 0x2000 && cp <= 0x200a) || cp === 0x2028 || cp === 0x2029 || cp === 0x205f || cp === 0x3000;
  },
  /** Character.isSpaceChar(int) */
  isSpaceChar(cp: number): boolean {
    return cp === 0x20 || cp === 0xa0 || cp === 0x1680 || (cp >= 0x2000 && cp <= 0x200a) || cp === 0x2028 || cp === 0x2029 || cp === 0x202f || cp === 0x205f || cp === 0x3000;
  },
};
