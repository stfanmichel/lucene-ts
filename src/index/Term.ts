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

// Port of org.apache.lucene.index.Term (Lucene 5.2.1).

import { javaStringHashCode } from "../util/JavaNumbers.js";
import { BytesRef } from "../util/BytesRef.js";

/**
 * A Term represents a word from text. This is the unit of search. It is composed of two elements, the text of the
 * word, as a string, and the name of the field that the text occurred in.
 * <p>Note that terms may represent more than words from text fields, but also things like dates, email addresses,
 * urls, etc.</p>
 */
export class Term {
  /** @internal */ field_: string;
  /** @internal */ bytes_: BytesRef;

  /** Constructs a Term with the given field and bytes. */
  constructor(fld: string, bytes: BytesRef);
  /** Constructs a Term with the given field and text. */
  constructor(fld: string, text: string);
  /** Constructs a Term with the given field and empty text. */
  constructor(fld: string);
  constructor(fld: string, bytesOrText?: BytesRef | string) {
    this.field_ = fld;
    this.bytes_ = bytesOrText === undefined ? new BytesRef() : typeof bytesOrText === "string" ? new BytesRef(bytesOrText) : bytesOrText;
  }

  /** Returns the field of this term. The field indicates the part of a document which this term came from. */
  field(): string {
    return this.field_;
  }

  /** Returns the text of this term. In the case of words, this is simply the text of the word. */
  text(): string {
    return Term.toString(this.bytes_);
  }

  /** Returns human-readable form of the term text. If the term is not unicode, the raw bytes will be printed instead. */
  static toString(termText: BytesRef): string {
    // the term might not be text, but usually is. so we make a best effort
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(termText.bytes.subarray(termText.offset, termText.offset + termText.length));
    } catch {
      return termText.toString();
    }
  }

  /** Returns the bytes of this term. */
  bytes(): BytesRef {
    return this.bytes_;
  }

  equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if (!(obj instanceof Term)) return false;
    return this.field_ === obj.field_ && this.bytes_.equals(obj.bytes_);
  }

  hashCode(): number {
    const prime = 31;
    let result = 1;
    result = (Math.imul(prime, result) + javaStringHashCode(this.field_)) | 0;
    result = (Math.imul(prime, result) + this.bytes_.hashCode()) | 0;
    return result;
  }

  /**
   * Compares two terms, returning a negative integer if this term belongs before the argument, zero if this term is
   * equal to the argument, and a positive integer if this term belongs after the argument. The ordering of terms is
   * first by field, then by text.
   */
  compareTo(other: Term): number {
    if (this.field_ === other.field_) {
      return this.bytes_.compareTo(other.bytes_);
    } else {
      // String.compareTo: UTF-16 code unit order (JS default string comparison)
      return javaCompareStrings(this.field_, other.field_);
    }
  }

  /** @internal */
  set(fld: string, bytes: BytesRef): void {
    this.field_ = fld;
    this.bytes_ = bytes;
  }

  toString(): string {
    return this.field_ + ":" + this.text();
  }
}

/** String.compareTo: difference of the first differing UTF-16 units, else difference of lengths. */
function javaCompareStrings(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = a.charCodeAt(i) - b.charCodeAt(i);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}
