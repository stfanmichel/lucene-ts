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

// Port of org.apache.lucene.index.TermsEnum (Lucene 5.2.1).
// Deviations: the deprecated docs()/docsAndPositions() (DocsEnum / DocsAndPositionsEnum) wrappers are not ported;
// TermsEnum.SeekStatus is the numeric enum TermsEnumSeekStatus (also reachable as TermsEnum.SeekStatus); the
// synchronized attributes() of EMPTY is not needed (single thread).

import { IllegalArgumentException, IllegalStateException, UnsupportedOperationException } from "../errors.js";
import { AttributeSource } from "../util/AttributeSource.js";
import type { Bits } from "../util/Bits.js";
import type { BytesRef } from "../util/BytesRef.js";
import type { BytesRefIterator } from "../util/BytesRefIterator.js";
import { PostingsEnum } from "./PostingsEnum.js";
import { TermState } from "./TermState.js";

/** Represents returned result from {@link TermsEnum.seekCeil}. */
export enum TermsEnumSeekStatus {
  /** The term was not found, and the end of iteration was hit. */
  END,
  /** The precise term was found. */
  FOUND,
  /** A different term was found after the requested term */
  NOT_FOUND,
}

/**
 * Iterator to seek ({@link seekCeil}, {@link seekExact}) or step through ({@link next}) terms to obtain
 * {@link term}, frequency information ({@link docFreq}), and the {@link PostingsEnum} for the current term.
 * <p>Term enumerations are always ordered by BytesRef.compareTo, which is Unicode sort order if the terms are
 * UTF-8 bytes. Each term in the enumeration is greater than the one before it.</p>
 * <p>The TermsEnum is unpositioned when you first obtain it and you must first successfully call {@link next} or
 * one of the <code>seek</code> methods.</p>
 * @lucene.experimental
 */
export abstract class TermsEnum implements BytesRefIterator {
  /** Reuse-friendly name of {@link TermsEnumSeekStatus} (Java: TermsEnum.SeekStatus). */
  static readonly SeekStatus = TermsEnumSeekStatus;

  private atts: AttributeSource | null = null;

  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Returns the related attributes. */
  attributes(): AttributeSource {
    if (this.atts === null) this.atts = new AttributeSource();
    return this.atts;
  }

  /**
   * Attempts to seek to the exact term, returning true if the term is found. If this returns false, the enum is
   * unpositioned. For some codecs, seekExact may be substantially faster than {@link seekCeil}.
   */
  seekExact(text: BytesRef): boolean;
  /** Seeks to the specified term by ordinal (position) as previously returned by {@link ord}. */
  seekExact(ord: number): void;
  /** Expert: seeks a specific position by {@link TermState} previously obtained from {@link termState}. */
  seekExact(term: BytesRef, state: TermState): void;
  seekExact(a: BytesRef | number, state?: TermState): boolean | void {
    if (typeof a === "number") return this.seekExactOrd(a);
    if (state === undefined) return this.seekExactTerm(a);
    return this.seekExactState(a, state);
  }

  /** seekExact(BytesRef): subclasses may override. */
  protected seekExactTerm(text: BytesRef): boolean {
    return this.seekCeil(text) === TermsEnumSeekStatus.FOUND;
  }

  /** seekExact(long ord). Subclasses implement it (throw UnsupportedOperationException when ords are unsupported). */
  protected abstract seekExactOrd(ord: number): void;

  /** seekExact(BytesRef, TermState): subclasses may override. */
  protected seekExactState(term: BytesRef, state: TermState): void {
    if (!this.seekExactTerm(term)) {
      throw new IllegalArgumentException("term=" + term + " does not exist");
    }
  }

  /** Seeks to the specified term, if it exists, or to the next (ceiling) term. */
  abstract seekCeil(text: BytesRef): TermsEnumSeekStatus;

  /** Increments the enumeration to the next element. Returns the resulting term, or null if the end was hit. */
  abstract next(): BytesRef | null;

  /** Returns current term. Do not call this when the enum is unpositioned. */
  abstract term(): BytesRef;

  /** Returns ordinal position for current term. This is an optional method (the codec may throw UnsupportedOperationException). */
  abstract ord(): number;

  /** Returns the number of documents containing the current term. */
  abstract docFreq(): number;

  /** Returns the total number of occurrences of this term across all documents. */
  abstract totalTermFreq(): number;

  /**
   * Get {@link PostingsEnum} for the current term, with control over whether freqs, positions, offsets or payloads
   * are required. Java has two overloads (the 2-argument one is final and passes {@link PostingsEnum.FREQS}); here
   * <code>flags</code> is optional and implementations MUST default it to {@link PostingsEnum.FREQS}.
   */
  abstract postings(liveDocs: Bits | null, reuse: PostingsEnum | null, flags?: number): PostingsEnum | null;

  /**
   * Expert: Returns the TermsEnums internal state to position the TermsEnum without re-seeking the term dictionary.
   * <p>NOTE: A seek by {@link TermState} might not capture the {@link AttributeSource}'s state.</p>
   */
  termState(): TermState {
    return new (class extends TermState {
      constructor() {
        super();
      }
      copyFrom(_other: TermState): void {
        throw new UnsupportedOperationException();
      }
    })();
  }

  /** An empty TermsEnum for quickly returning an empty instance e.g. in {@link Terms.iterator}. */
  static get EMPTY(): TermsEnum {
    return emptyTermsEnum();
  }
}

let EMPTY_ENUM: TermsEnum | null = null;

function emptyTermsEnum(): TermsEnum {
  if (EMPTY_ENUM === null) {
    const never = (): never => {
      throw new IllegalStateException("this method should never be called");
    };
    EMPTY_ENUM = new (class extends TermsEnum {
      constructor() {
        super();
      }
      seekCeil(_term: BytesRef): TermsEnumSeekStatus {
        return TermsEnumSeekStatus.END;
      }
      protected seekExactOrd(_ord: number): void {}
      term(): BytesRef {
        return never();
      }
      docFreq(): number {
        return never();
      }
      totalTermFreq(): number {
        return never();
      }
      ord(): number {
        return never();
      }
      postings(_liveDocs: Bits | null, _reuse: PostingsEnum | null, _flags?: number): PostingsEnum | null {
        return never();
      }
      next(): BytesRef | null {
        return null;
      }
      override termState(): TermState {
        return never();
      }
      protected override seekExactState(_term: BytesRef, _state: TermState): void {
        never();
      }
    })();
  }
  return EMPTY_ENUM;
}
