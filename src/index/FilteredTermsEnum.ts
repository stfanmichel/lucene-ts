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

// Port of org.apache.lucene.index.FilteredTermsEnum (Lucene 5.2.1).

import { UnsupportedOperationException } from "../errors.js";
import type { AttributeSource } from "../util/AttributeSource.js";
import type { Bits } from "../util/Bits.js";
import type { BytesRef } from "../util/BytesRef.js";
import { lassert } from "../util/assertions.js";
import type { PostingsEnum } from "./PostingsEnum.js";
import type { TermState } from "./TermState.js";
import { TermsEnum, TermsEnumSeekStatus } from "./TermsEnum.js";

/** Return value, if term should be accepted or the iteration should {@code END}. The {@code *_SEEK} values denote, that after handling the current term the enum should call {@link FilteredTermsEnum#nextSeekTerm} and step forward. */
export enum AcceptStatus {
  /** Accept the term and position the enum at the next term. */
  YES,
  /** Accept the term and advance ({@link FilteredTermsEnum#nextSeekTerm(BytesRef)}) to the next term. */
  YES_AND_SEEK,
  /** Reject the term and position the enum at the next term. */
  NO,
  /** Reject the term and advance ({@link FilteredTermsEnum#nextSeekTerm(BytesRef)}) to the next term. */
  NO_AND_SEEK,
  /** Reject the term and stop enumerating. */
  END,
}

/** Abstract class for enumerating a subset of all terms. Term enumerations are always ordered by BytesRef.compareTo. Each term in the enumeration is greater than all that precede it. */
export abstract class FilteredTermsEnum extends TermsEnum {
  private initialSeekTerm: BytesRef | null = null;
  private doSeek: boolean;

  /** Which term the enum is currently positioned to. */
  protected actualTerm: BytesRef | null = null;

  protected readonly tenum: TermsEnum;

  /** Return if term is accepted, not accepted or the iteration should ended (and possibly seek). */
  protected abstract accept(term: BytesRef): AcceptStatus;

  /** Creates a filtered {@link TermsEnum} on a terms enum. */
  protected constructor(tenum: TermsEnum, startWithSeek = true) {
    super();
    lassert(() => tenum !== null);
    this.tenum = tenum;
    this.doSeek = startWithSeek;
  }

  /** Use this method to set the initial {@link BytesRef} to seek before iterating. */
  protected setInitialSeekTerm(term: BytesRef | null): void {
    this.initialSeekTerm = term;
  }

  /** On the first call to {@link #next} or if {@link #accept} returns {@link AcceptStatus#YES_AND_SEEK} or {@link AcceptStatus#NO_AND_SEEK}, this method will be called to eventually seek the underlying TermsEnum to a new position. On the first call, {@code currentTerm} will be {@code null}, later calls will provide the term the underlying enum is positioned at. */
  protected nextSeekTerm(_currentTerm: BytesRef | null): BytesRef | null {
    const t = this.initialSeekTerm;
    this.initialSeekTerm = null;
    return t;
  }

  /** Returns the related attributes, the returned {@link AttributeSource} is shared with the delegate {@code TermsEnum}. */
  override attributes(): AttributeSource {
    return this.tenum.attributes();
  }

  term(): BytesRef {
    return this.tenum.term();
  }

  docFreq(): number {
    return this.tenum.docFreq();
  }

  totalTermFreq(): number {
    return this.tenum.totalTermFreq();
  }

  /** This enum does not support seeking! */
  protected override seekExactTerm(_term: BytesRef): boolean {
    throw new UnsupportedOperationException(this.constructor.name + " does not support seeking");
  }

  /** This enum does not support seeking! */
  seekCeil(_term: BytesRef): TermsEnumSeekStatus {
    throw new UnsupportedOperationException(this.constructor.name + " does not support seeking");
  }

  /** This enum does not support seeking! */
  protected seekExactOrd(_ord: number): void {
    throw new UnsupportedOperationException(this.constructor.name + " does not support seeking");
  }

  ord(): number {
    return this.tenum.ord();
  }

  postings(bits: Bits | null, reuse: PostingsEnum | null, flags?: number): PostingsEnum | null {
    return this.tenum.postings(bits, reuse, flags);
  }

  /** This enum does not support seeking! */
  protected override seekExactState(_term: BytesRef, _state: TermState): void {
    throw new UnsupportedOperationException(this.constructor.name + " does not support seeking");
  }

  /** Returns the filtered enums term state */
  override termState(): TermState {
    lassert(() => this.tenum !== null);
    return this.tenum.termState();
  }

  next(): BytesRef | null {
    for (;;) {
      // Seek or forward the iterator
      if (this.doSeek) {
        this.doSeek = false;
        const t = this.nextSeekTerm(this.actualTerm);
        lassert(
          () => this.actualTerm === null || t === null || t.compareTo(this.actualTerm!) > 0,
          () => "curTerm=" + this.actualTerm + " seekTerm=" + t,
        );
        if (t === null || this.tenum.seekCeil(t) === TermsEnumSeekStatus.END) {
          // no more terms to seek to or enum exhausted
          return null;
        }
        this.actualTerm = this.tenum.term();
      } else {
        this.actualTerm = this.tenum.next();
        if (this.actualTerm === null) {
          // enum exhausted
          return null;
        }
      }

      // check if term is accepted
      switch (this.accept(this.actualTerm)) {
        case AcceptStatus.YES_AND_SEEK:
          this.doSeek = true;
          // term accepted, but we need to seek so fall-through
          return this.actualTerm;
        case AcceptStatus.YES:
          // term accepted
          return this.actualTerm;
        case AcceptStatus.NO_AND_SEEK:
          // invalid term, seek next time
          this.doSeek = true;
          break;
        case AcceptStatus.END:
          // we are supposed to end the enum
          return null;
        default:
          // AcceptStatus.NO: just continue
          break;
      }
    }
  }
}
