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

// Port of org.apache.lucene.analysis.util.CharacterUtils (Lucene 5.2.1).
// Deviations: char[] is a Uint16Array; CharSequence is a string; the codePointAt overloads are one method dispatching on the argument type;
// the CharacterBuffer fields are exposed (package-private in Java).

import type { Reader } from "../../io/Reader.js";
import { IllegalArgumentException, IndexOutOfBoundsException } from "../../errors.js";
import { lassert } from "../../util/assertions.js";
import { Character } from "../../util/Character.js";

/** A simple IO buffer to use with {@link CharacterUtils#fill(CharacterBuffer, Reader)}. */
export class CharacterBuffer {
  /** @internal */ readonly buffer: Uint16Array;
  /** @internal */ offset: number;
  /** @internal */ length: number;
  // NOTE: not private so that Java4CharacterUtils/Java5CharacterUtils can access
  /** @internal */ lastTrailingHighSurrogate = 0;

  /** @internal */
  constructor(buffer: Uint16Array, offset: number, length: number) {
    this.buffer = buffer;
    this.offset = offset;
    this.length = length;
  }

  /** Returns the internal buffer */
  getBuffer(): Uint16Array {
    return this.buffer;
  }

  /** Returns the data offset in the internal buffer. */
  getOffset(): number {
    return this.offset;
  }

  /** Return the length of the data in the internal buffer starting at {@link #getOffset()} */
  getLength(): number {
    return this.length;
  }

  /** Resets the CharacterBuffer. All internals are reset to its default values. */
  reset(): void {
    this.offset = 0;
    this.length = 0;
    this.lastTrailingHighSurrogate = 0;
  }
}

function readFully(reader: Reader, dest: Uint16Array, offset: number, len: number): number {
  let read = 0;
  while (read < len) {
    const r = reader.read(dest, offset + read, len - read);
    if (r === -1) break;
    read += r;
  }
  return read;
}

/** {@link CharacterUtils} provides a unified interface to Character-related operations to implement backwards compatible character operations based on a {@link Version} instance. */
export abstract class CharacterUtils {
  /** Creates a new {@link CharacterBuffer} and allocates a char[] of the given bufferSize. */
  static newCharacterBuffer(bufferSize: number): CharacterBuffer {
    if (bufferSize < 2) throw new IllegalArgumentException("buffersize must be >= 2");
    return new CharacterBuffer(new Uint16Array(bufferSize), 0, 0);
  }

  /** Returns the code point at the given index of the string / char array (limit = exclusive end for char arrays). */
  abstract codePointAt(seq: string | Uint16Array, offset: number, limit?: number): number;

  /** Returns the number of code points in the given string. */
  abstract codePointCount(seq: string): number;

  /** Fills the {@link CharacterBuffer} with characters read from the given reader {@link Reader}. */
  abstract fill(buffer: CharacterBuffer, reader: Reader, numChars?: number): boolean;

  /** Return the index within buf[start:start+count] which is by offset code points from index. */
  abstract offsetByCodePoints(buf: Uint16Array, start: number, count: number, index: number, offset: number): number;

  /** Converts each unicode codepoint to lowerCase via {@link Character#toLowerCase(int)} starting at the given offset. */
  toLowerCase(buffer: Uint16Array, offset: number, limit: number): void {
    lassert(() => buffer.length >= limit);
    for (let i = offset; i < limit; ) {
      i += Character.toChars(Character.toLowerCase(this.codePointAt(buffer, i, limit)), buffer, i);
    }
  }

  /** Converts each unicode codepoint to UpperCase via {@link Character#toUpperCase(int)} starting at the given offset. */
  toUpperCase(buffer: Uint16Array, offset: number, limit: number): void {
    lassert(() => buffer.length >= limit);
    for (let i = offset; i < limit; ) {
      i += Character.toChars(Character.toUpperCase(this.codePointAt(buffer, i, limit)), buffer, i);
    }
  }

  /** Converts a sequence of Java characters to a sequence of unicode code points. */
  toCodePoints(src: Uint16Array, srcOff: number, srcLen: number, dest: Int32Array | number[], destOff: number): number {
    if (srcLen < 0) throw new IllegalArgumentException("srcLen must be >= 0");
    let codePointCount = 0;
    for (let i = 0; i < srcLen; ) {
      const cp = this.codePointAt(src, srcOff + i, srcOff + srcLen);
      const charCount = Character.charCount(cp);
      dest[destOff + codePointCount++] = cp;
      i += charCount;
    }
    return codePointCount;
  }

  /** Converts a sequence of unicode code points to a sequence of Java characters. */
  toChars(src: Int32Array | number[], srcOff: number, srcLen: number, dest: Uint16Array, destOff: number): number {
    if (srcLen < 0) throw new IllegalArgumentException("srcLen must be >= 0");
    let written = 0;
    for (let i = 0; i < srcLen; ++i) {
      written += Character.toChars(src[srcOff + i]!, dest, destOff + written);
    }
    return written;
  }

  /** Returns the singleton instance of the (Java 5+) CharacterUtils. */
  static getInstance(): CharacterUtils {
    return JAVA_5;
  }

  /** @deprecated Returns a {@link CharacterUtils} implementation according to Lucene 4.3 (char based). */
  static getJava4Instance(): CharacterUtils {
    return JAVA_4;
  }
}

class Java5CharacterUtils extends CharacterUtils {
  codePointAt(seq: string | Uint16Array, offset: number, limit?: number): number {
    return Character.codePointAt(seq, offset, limit);
  }

  codePointCount(seq: string): number {
    return Character.codePointCount(seq, 0, seq.length);
  }

  fill(buffer: CharacterBuffer, reader: Reader, numChars: number = buffer.buffer.length): boolean {
    lassert(() => buffer.buffer.length >= 2);
    if (numChars < 2 || numChars > buffer.buffer.length) {
      throw new IllegalArgumentException("numChars must be >= 2 and <= the buffer size");
    }
    const charBuffer = buffer.buffer;
    buffer.offset = 0;
    let offset: number;
    // Install the previously saved ending high surrogate:
    if (buffer.lastTrailingHighSurrogate !== 0) {
      charBuffer[0] = buffer.lastTrailingHighSurrogate;
      buffer.lastTrailingHighSurrogate = 0;
      offset = 1;
    } else {
      offset = 0;
    }
    const read = readFully(reader, charBuffer, offset, numChars - offset);
    buffer.length = offset + read;
    const result = buffer.length === numChars;
    if (buffer.length < numChars) {
      // We failed to fill the buffer. Even if the last char is a high surrogate, there is nothing we can do
      return result;
    }
    if (Character.isHighSurrogate(charBuffer[buffer.length - 1]!)) {
      buffer.lastTrailingHighSurrogate = charBuffer[--buffer.length]!;
    }
    return result;
  }

  offsetByCodePoints(buf: Uint16Array, start: number, count: number, index: number, offset: number): number {
    return Character.offsetByCodePoints(buf, start, count, index, offset);
  }
}

class Java4CharacterUtils extends CharacterUtils {
  codePointAt(seq: string | Uint16Array, offset: number, limit?: number): number {
    if (typeof seq === "string") return seq.charCodeAt(offset);
    if (limit !== undefined && offset >= limit) throw new IndexOutOfBoundsException("offset must be less than limit");
    return seq[offset]!;
  }

  codePointCount(seq: string): number {
    return seq.length;
  }

  fill(buffer: CharacterBuffer, reader: Reader, numChars: number = buffer.buffer.length): boolean {
    lassert(() => buffer.buffer.length >= 1);
    if (numChars < 1 || numChars > buffer.buffer.length) {
      throw new IllegalArgumentException("numChars must be >= 1 and <= the buffer size");
    }
    buffer.offset = 0;
    const read = readFully(reader, buffer.buffer, 0, numChars);
    buffer.length = read;
    buffer.lastTrailingHighSurrogate = 0;
    return read === numChars;
  }

  offsetByCodePoints(_buf: Uint16Array, _start: number, count: number, index: number, offset: number): number {
    const result = index + offset;
    if (result < 0 || result > count) throw new IndexOutOfBoundsException();
    return result;
  }
}

const JAVA_4 = new Java4CharacterUtils();
const JAVA_5 = new Java5CharacterUtils();
