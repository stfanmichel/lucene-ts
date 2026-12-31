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

// Port of org.apache.lucene.analysis.tokenattributes.CharTermAttribute + CharTermAttributeImpl (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).
// char[] is a Uint16Array; CharSequence.charAt() returns the UTF-16 code unit as a number; append(...) is a single method accepting
// string | CharsRef | StringBuilder | CharTermAttribute | null (a Java char is a one-character string).

import { IllegalArgumentException, IndexOutOfBoundsException } from "../../errors.js";
import { ArrayUtil } from "../../util/ArrayUtil.js";
import { Attribute } from "../../util/Attribute.js";
import type { AttributeClass } from "../../util/Attribute.js";
import { AttributeFactory } from "../../util/AttributeFactory.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";
import type { AttributeReflector } from "../../util/AttributeReflector.js";
import type { BytesRef } from "../../util/BytesRef.js";
import { BytesRefBuilder } from "../../util/BytesRefBuilder.js";
import { CharsRef } from "../../util/CharsRef.js";
import { RamUsageEstimator } from "../../util/RamUsageEstimator.js";
import type { StringBuilder } from "../../util/StringBuilder.js";
import { TermToBytesRefAttribute } from "./TermToBytesRefAttribute.js";

/** What CharTermAttribute.append() accepts: a CharSequence (string, CharsRef, another CharTermAttribute), a StringBuilder or null. */
export type CharTermAppendable = string | CharsRef | StringBuilder | CharTermAttribute | null | undefined;

/** The term text of a Token. */
export abstract class CharTermAttribute extends Attribute {
  /** Copies the contents of buffer, starting at offset for length characters, into the termBuffer array. */
  abstract copyBuffer(buffer: Uint16Array, offset: number, length: number): void;

  /** Returns the internal termBuffer character array which you can then directly alter. */
  abstract buffer(): Uint16Array;

  /** Grows the termBuffer to at least size newSize, preserving the existing content. */
  abstract resizeBuffer(newSize: number): Uint16Array;

  /** Set number of valid characters (length of the term) in the termBuffer array. */
  abstract setLength(length: number): CharTermAttribute;

  /** Sets the length of the termBuffer to zero. */
  abstract setEmpty(): CharTermAttribute;

  /** CharSequence.length() */
  abstract length(): number;

  /** CharSequence.charAt(): the UTF-16 code unit at index */
  abstract charAt(index: number): number;

  /** CharSequence.subSequence() */
  abstract subSequence(start: number, end: number): string;

  /** Appends a CharSequence (or the one-char string / StringBuilder / CharTermAttribute overloads); (csq, start, end) appends a range. */
  abstract append(csq: CharTermAppendable, start?: number, end?: number): CharTermAttribute;
}

/** Default implementation of {@link CharTermAttribute}. */
export class CharTermAttributeImpl extends AttributeImpl implements CharTermAttribute, TermToBytesRefAttribute {
  static readonly attributeInterfaces: AttributeClass[] = [CharTermAttribute, TermToBytesRefAttribute];

  private static readonly MIN_BUFFER_SIZE = 10;

  private termBuffer: Uint16Array = new Uint16Array(ArrayUtil.oversize(CharTermAttributeImpl.MIN_BUFFER_SIZE, RamUsageEstimator.NUM_BYTES_CHAR));
  private termLength = 0;
  private bytes: BytesRefBuilder = new BytesRefBuilder();

  copyBuffer(buffer: Uint16Array, offset: number, length: number): void {
    this.growTermBuffer(length);
    this.termBuffer.set(buffer.subarray(offset, offset + length), 0);
    this.termLength = length;
  }

  buffer(): Uint16Array {
    return this.termBuffer;
  }

  resizeBuffer(newSize: number): Uint16Array {
    if (this.termBuffer.length < newSize) {
      // Not big enough; create a new array with slight over allocation and preserve content
      const newCharBuffer = new Uint16Array(ArrayUtil.oversize(newSize, RamUsageEstimator.NUM_BYTES_CHAR));
      newCharBuffer.set(this.termBuffer, 0);
      this.termBuffer = newCharBuffer;
    }
    return this.termBuffer;
  }

  private growTermBuffer(newSize: number): void {
    if (this.termBuffer.length < newSize) {
      // Not big enough; create a new array with slight over allocation:
      this.termBuffer = new Uint16Array(ArrayUtil.oversize(newSize, RamUsageEstimator.NUM_BYTES_CHAR));
    }
  }

  setLength(length: number): CharTermAttribute {
    if (length > this.termBuffer.length) throw new IllegalArgumentException("length " + length + " exceeds the size of the termBuffer (" + this.termBuffer.length + ")");
    this.termLength = length;
    return this;
  }

  setEmpty(): CharTermAttribute {
    this.termLength = 0;
    return this;
  }

  // *** TermToBytesRefAttribute interface ***
  fillBytesRef(): void {
    this.bytes.copyChars(this.termBuffer, 0, this.termLength);
  }

  getBytesRef(): BytesRef {
    return this.bytes.get();
  }

  // *** CharSequence interface ***
  length(): number {
    return this.termLength;
  }

  charAt(index: number): number {
    if (index >= this.termLength) throw new IndexOutOfBoundsException();
    return this.termBuffer[index]!;
  }

  subSequence(start: number, end: number): string {
    if (start > this.termLength || end > this.termLength) throw new IndexOutOfBoundsException();
    return String.fromCharCode(...this.termBuffer.subarray(start, end));
  }

  // *** Appendable interface ***
  append(csq: CharTermAppendable, start?: number, end?: number): CharTermAttribute {
    if (csq === null || csq === undefined) {
      // needed for Appendable compliance
      if (start === undefined) return this.appendNull();
      csq = "null";
    }
    if (start === undefined) {
      if (typeof csq === "string") return this.appendString(csq);
      if (csq instanceof CharsRef) return this.append(csq, 0, csq.length);
      if (csq instanceof CharTermAttributeImpl || isCharTermAttribute(csq)) return this.appendTermAtt(csq);
      return this.appendString(csq.toString()); // StringBuilder
    }
    const e = end as number;
    const csqlen = typeof csq === "string" ? csq.length : isCharTermAttribute(csq) ? csq.length() : csq instanceof CharsRef ? csq.length : csq.toString().length;
    const len = e - start;
    if (len < 0 || start > csqlen || e > csqlen) throw new IndexOutOfBoundsException();
    if (len === 0) return this;
    this.resizeBuffer(this.termLength + len);
    if (typeof csq === "string") {
      for (let i = 0; i < len; i++) this.termBuffer[this.termLength + i] = csq.charCodeAt(start + i);
    } else if (isCharTermAttribute(csq)) {
      this.termBuffer.set(csq.buffer().subarray(start, start + len), this.termLength);
    } else if (csq instanceof CharsRef) {
      for (let i = 0; i < len; i++) this.termBuffer[this.termLength + i] = csq.charAt(start + i);
    } else {
      const s = csq.toString();
      for (let i = 0; i < len; i++) this.termBuffer[this.termLength + i] = s.charCodeAt(start + i);
    }
    this.termLength += len;
    return this;
  }

  private appendString(s: string): CharTermAttribute {
    const len = s.length;
    const buf = this.resizeBuffer(this.termLength + len);
    for (let i = 0; i < len; i++) buf[this.termLength + i] = s.charCodeAt(i);
    this.termLength += len;
    return this;
  }

  private appendTermAtt(ta: CharTermAttribute): CharTermAttribute {
    const len = ta.length();
    const src = ta.buffer().slice(0, len);
    this.resizeBuffer(this.termLength + len).set(src, this.termLength);
    this.termLength += len;
    return this;
  }

  private appendNull(): CharTermAttribute {
    this.resizeBuffer(this.termLength + 4);
    this.termBuffer[this.termLength++] = 110; // 'n'
    this.termBuffer[this.termLength++] = 117; // 'u'
    this.termBuffer[this.termLength++] = 108; // 'l'
    this.termBuffer[this.termLength++] = 108; // 'l'
    return this;
  }

  override hashCode(): number {
    let code = this.termLength;
    code = (Math.imul(code, 31) + ArrayUtil.hashCode(this.termBuffer, 0, this.termLength)) | 0;
    return code;
  }

  clear(): void {
    this.termLength = 0;
  }

  override clone(): CharTermAttributeImpl {
    const t = super.clone() as CharTermAttributeImpl;
    // Do a deep clone
    t.termBuffer = new Uint16Array(this.termLength);
    t.termBuffer.set(this.termBuffer.subarray(0, this.termLength), 0);
    t.bytes = new BytesRefBuilder();
    t.bytes.copyBytes(this.bytes.get());
    return t;
  }

  override equals(other: unknown): boolean {
    if (other === this) {
      return true;
    }

    if (other instanceof CharTermAttributeImpl) {
      const o = other;
      if (this.termLength !== o.termLength) return false;
      for (let i = 0; i < this.termLength; i++) {
        if (this.termBuffer[i] !== o.termBuffer[i]) {
          return false;
        }
      }
      return true;
    }

    return false;
  }

  override toString(): string {
    let s = "";
    for (let i = 0; i < this.termLength; i += 4096) {
      s += String.fromCharCode(...this.termBuffer.subarray(i, Math.min(this.termLength, i + 4096)));
    }
    return s;
  }

  override reflectWith(reflector: AttributeReflector): void {
    reflector.reflect(CharTermAttribute, "term", this.toString());
    this.fillBytesRef();
    reflector.reflect(TermToBytesRefAttribute, "bytes", this.bytes.toBytesRef());
  }

  copyTo(target: AttributeImpl): void {
    const t = target as unknown as CharTermAttribute;
    t.copyBuffer(this.termBuffer, 0, this.termLength);
  }
}

function isCharTermAttribute(o: unknown): o is CharTermAttribute {
  return o instanceof CharTermAttributeImpl || (typeof o === "object" && o !== null && typeof (o as CharTermAttribute).resizeBuffer === "function");
}

AttributeFactory.registerDefaultImpl(CharTermAttribute, CharTermAttributeImpl);
AttributeFactory.registerDefaultImpl(TermToBytesRefAttribute, CharTermAttributeImpl);
