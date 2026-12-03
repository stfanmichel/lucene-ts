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

// Port of org.apache.lucene.index.MultiTermsEnum (Lucene 5.2.1).
// Deviations: ords are unsupported (as in Java); the 2-arg postings(liveDocs, reuse) is the optional-flags form.

import { UnsupportedOperationException } from "../errors.js";
import type { Bits } from "../util/Bits.js";
import type { BytesRef } from "../util/BytesRef.js";
import { BytesRefBuilder } from "../util/BytesRefBuilder.js";
import { PriorityQueue } from "../util/PriorityQueue.js";
import { lassert } from "../util/assertions.js";
import { BitsSlice } from "./BitsSlice.js";
import { MultiBits } from "./MultiBits.js";
import { EnumWithSlice, MultiPostingsEnum } from "./MultiPostingsEnum.js";
import { PostingsEnum } from "./PostingsEnum.js";
import type { ReaderSlice } from "./ReaderSlice.js";
import { TermsEnum, TermsEnumSeekStatus } from "./TermsEnum.js";

/** Holds a sub-TermsEnum with its index. */
export class TermsEnumIndex {
  static readonly EMPTY_ARRAY: TermsEnumIndex[] = [];
  readonly subIndex: number;
  readonly termsEnum: TermsEnum;

  constructor(termsEnum: TermsEnum, subIndex: number) {
    this.termsEnum = termsEnum;
    this.subIndex = subIndex;
  }
}

/** A sub-TermsEnum with its slice and current term. */
export class TermsEnumWithSlice {
  readonly subSlice: ReaderSlice;
  terms: TermsEnum | null = null;
  current: BytesRef | null = null;
  readonly index: number;

  constructor(index: number, subSlice: ReaderSlice) {
    this.subSlice = subSlice;
    this.index = index;
    lassert(() => subSlice.length >= 0, () => "length=" + subSlice.length);
  }

  reset(terms: TermsEnum, term: BytesRef): void {
    this.terms = terms;
    this.current = term;
  }

  toString(): string {
    return this.subSlice.toString() + ":" + String(this.terms);
  }
}

class TermMergeQueue extends PriorityQueue<TermsEnumWithSlice> {
  constructor(size: number) {
    super(size, false);
  }

  protected lessThan(termsA: TermsEnumWithSlice, termsB: TermsEnumWithSlice): boolean {
    const cmp = termsA.current!.compareTo(termsB.current!);
    if (cmp !== 0) {
      return cmp < 0;
    } else {
      return termsA.subSlice.start < termsB.subSlice.start;
    }
  }
}

/**
 * Exposes {@link TermsEnum} API, merged from {@link TermsEnum} API of sub-segments. This does a merge sort, by term
 * text, of the sub-readers.
 * @lucene.experimental
 */
export class MultiTermsEnum extends TermsEnum {
  private readonly queue: TermMergeQueue;
  private readonly subs: TermsEnumWithSlice[]; // all of our subs (one per sub-reader)
  private readonly currentSubs: (TermsEnumWithSlice | undefined)[]; // current subs that have at least one term for this field
  private readonly top: TermsEnumWithSlice[];
  private readonly subDocs: EnumWithSlice[];

  private lastSeek: BytesRef | null = null;
  private lastSeekExact = false;
  private readonly lastSeekScratch = new BytesRefBuilder();

  private numTop = 0;
  private numSubs = 0;
  private current: BytesRef | null = null;

  /** Returns how many sub-reader slices contain the current term. @see getMatchArray */
  getMatchCount(): number {
    return this.numTop;
  }

  /** Returns sub-reader slices positioned to the current term. */
  getMatchArray(): TermsEnumWithSlice[] {
    return this.top;
  }

  /** Sole constructor. @param slices Which sub-reader slices we should merge. */
  constructor(slices: readonly ReaderSlice[]) {
    super();
    this.queue = new TermMergeQueue(slices.length);
    this.top = new Array<TermsEnumWithSlice>(slices.length);
    this.subs = new Array<TermsEnumWithSlice>(slices.length);
    this.subDocs = new Array<EnumWithSlice>(slices.length);
    for (let i = 0; i < slices.length; i++) {
      this.subs[i] = new TermsEnumWithSlice(i, slices[i]);
      this.subDocs[i] = new EnumWithSlice();
      this.subDocs[i].slice = slices[i];
    }
    this.currentSubs = new Array<TermsEnumWithSlice | undefined>(slices.length);
  }

  term(): BytesRef {
    return this.current!;
  }

  /** The terms array must be newly created TermsEnum, ie {@link TermsEnum.next} has not yet been called. */
  reset(termsEnumsIndex: readonly TermsEnumIndex[]): TermsEnum {
    lassert(() => termsEnumsIndex.length <= this.top.length);
    this.numSubs = 0;
    this.numTop = 0;
    this.queue.clear();
    for (let i = 0; i < termsEnumsIndex.length; i++) {
      const termsEnumIndex = termsEnumsIndex[i];
      lassert(() => termsEnumIndex !== null);

      const term = termsEnumIndex.termsEnum.next();
      if (term !== null) {
        const entry = this.subs[termsEnumIndex.subIndex];
        entry.reset(termsEnumIndex.termsEnum, term);
        this.queue.add(entry);
        this.currentSubs[this.numSubs++] = entry;
      } else {
        // field has no terms
      }
    }

    if (this.queue.size() === 0) {
      return TermsEnum.EMPTY;
    } else {
      return this;
    }
  }

  protected override seekExactTerm(term: BytesRef): boolean {
    this.queue.clear();
    this.numTop = 0;

    let seekOpt = false;
    if (this.lastSeek !== null && this.lastSeek.compareTo(term) <= 0) {
      seekOpt = true;
    }

    this.lastSeek = null;
    this.lastSeekExact = true;

    for (let i = 0; i < this.numSubs; i++) {
      const sub = this.currentSubs[i]!;
      let status: boolean;
      if (seekOpt) {
        const curTerm = sub.current;
        if (curTerm !== null) {
          const cmp = term.compareTo(curTerm);
          if (cmp === 0) {
            status = true;
          } else if (cmp < 0) {
            status = false;
          } else {
            status = sub.terms!.seekExact(term);
          }
        } else {
          status = false;
        }
      } else {
        status = sub.terms!.seekExact(term);
      }

      if (status) {
        this.top[this.numTop++] = sub;
        this.current = sub.current = sub.terms!.term();
        lassert(() => term.equals(sub.current));
      }
    }

    // if at least one sub had exact match to the requested term then we found match
    return this.numTop > 0;
  }

  seekCeil(term: BytesRef): TermsEnumSeekStatus {
    this.queue.clear();
    this.numTop = 0;
    this.lastSeekExact = false;

    let seekOpt = false;
    if (this.lastSeek !== null && this.lastSeek.compareTo(term) <= 0) {
      seekOpt = true;
    }

    this.lastSeekScratch.copyBytes(term);
    this.lastSeek = this.lastSeekScratch.get();

    for (let i = 0; i < this.numSubs; i++) {
      const sub = this.currentSubs[i]!;
      let status: TermsEnumSeekStatus;
      if (seekOpt) {
        const curTerm = sub.current;
        if (curTerm !== null) {
          const cmp = term.compareTo(curTerm);
          if (cmp === 0) {
            status = TermsEnumSeekStatus.FOUND;
          } else if (cmp < 0) {
            status = TermsEnumSeekStatus.NOT_FOUND;
          } else {
            status = sub.terms!.seekCeil(term);
          }
        } else {
          status = TermsEnumSeekStatus.END;
        }
      } else {
        status = sub.terms!.seekCeil(term);
      }

      if (status === TermsEnumSeekStatus.FOUND) {
        this.top[this.numTop++] = sub;
        this.current = sub.current = sub.terms!.term();
      } else {
        if (status === TermsEnumSeekStatus.NOT_FOUND) {
          sub.current = sub.terms!.term();
          lassert(() => sub.current !== null);
          this.queue.add(sub);
        } else {
          // enum exhausted
          sub.current = null;
        }
      }
    }

    if (this.numTop > 0) {
      // at least one sub had exact match to the requested term
      return TermsEnumSeekStatus.FOUND;
    } else if (this.queue.size() > 0) {
      // no sub had exact match, but at least one sub found a term after the requested term
      this.pullTop();
      return TermsEnumSeekStatus.NOT_FOUND;
    } else {
      return TermsEnumSeekStatus.END;
    }
  }

  protected override seekExactOrd(_ord: number): void {
    throw new UnsupportedOperationException();
  }

  ord(): number {
    throw new UnsupportedOperationException();
  }

  private pullTop(): void {
    // extract all subs from the queue that have the same top term
    lassert(() => this.numTop === 0);
    for (;;) {
      this.top[this.numTop++] = this.queue.pop()!;
      if (this.queue.size() === 0 || !this.queue.top()!.current!.bytesEquals(this.top[0].current!)) {
        break;
      }
    }
    this.current = this.top[0].current;
  }

  private pushTop(): void {
    // call next() on each top, and put back into queue
    for (let i = 0; i < this.numTop; i++) {
      this.top[i].current = this.top[i].terms!.next();
      if (this.top[i].current !== null) {
        this.queue.add(this.top[i]);
      } else {
        // no more fields in this reader
      }
    }
    this.numTop = 0;
  }

  next(): BytesRef | null {
    // restore queue
    if (this.lastSeekExact) {
      // Must seekCeil at this point, so those subs that didn't have the term can find the following term. NOTE: we could save some CPU by only seekCeil the subs that didn't match the last exact seek... but most impls short-circuit if you seekCeil to term they are already on.
      const status = this.seekCeil(this.current!);
      lassert(() => status === TermsEnumSeekStatus.FOUND);
      this.lastSeekExact = false;
    }
    this.lastSeek = null;

    // restore queue
    this.pushTop();

    // gather equal top fields
    if (this.queue.size() > 0) {
      // TODO: we could maybe defer this somewhat costly operation until one of the APIs that needs to see the top is invoked (docFreq, postings, etc.)
      this.pullTop();
    } else {
      this.current = null;
    }

    return this.current;
  }

  docFreq(): number {
    let sum = 0;
    for (let i = 0; i < this.numTop; i++) {
      sum += this.top[i].terms!.docFreq();
    }
    return sum;
  }

  totalTermFreq(): number {
    let sum = 0;
    for (let i = 0; i < this.numTop; i++) {
      const v = this.top[i].terms!.totalTermFreq();
      if (v === -1) {
        return v;
      }
      sum += v;
    }
    return sum;
  }

  postings(liveDocs: Bits | null, reuse: PostingsEnum | null, flags: number = PostingsEnum.FREQS): PostingsEnum | null {
    let docsEnum: MultiPostingsEnum;
    // Can only reuse if incoming enum is also a MultiPostingsEnum
    if (reuse !== null && reuse instanceof MultiPostingsEnum) {
      docsEnum = reuse;
      // ... and was previously created w/ this MultiTermsEnum:
      if (!docsEnum.canReuse(this)) {
        docsEnum = new MultiPostingsEnum(this, this.subs.length);
      }
    } else {
      docsEnum = new MultiPostingsEnum(this, this.subs.length);
    }

    let multiLiveDocs: MultiBits | null;
    if (liveDocs instanceof MultiBits) {
      multiLiveDocs = liveDocs;
    } else {
      multiLiveDocs = null;
    }

    let upto = 0;

    for (let i = 0; i < this.numTop; i++) {
      const entry = this.top[i];

      let b: Bits | null;
      if (multiLiveDocs !== null) {
        // optimize for common case: requested skip docs is a congruent sub-slice of MultiBits: in this case, we just pull the liveDocs from the sub reader, rather than making the inefficient Slice(Multi(sub-readers)):
        const sub = multiLiveDocs.getMatchingSub(entry.subSlice);
        if (sub.matches) {
          b = sub.result;
        } else {
          // custom case: requested skip docs is foreign: must slice it on every access
          b = new BitsSlice(liveDocs!, entry.subSlice);
        }
      } else if (liveDocs !== null) {
        b = new BitsSlice(liveDocs, entry.subSlice);
      } else {
        // no deletions
        b = null;
      }

      lassert(() => entry.index < docsEnum.subPostingsEnums.length, () => entry.index + " vs " + docsEnum.subPostingsEnums.length + "; " + this.subs.length);
      const subPostingsEnum = entry.terms!.postings(b, docsEnum.subPostingsEnums[entry.index], flags);
      lassert(() => subPostingsEnum !== null);
      docsEnum.subPostingsEnums[entry.index] = subPostingsEnum;
      this.subDocs[upto].postingsEnum = subPostingsEnum;
      this.subDocs[upto].slice = entry.subSlice;
      upto++;
    }

    return docsEnum.reset(this.subDocs, upto);
  }

  override toString(): string {
    return "MultiTermsEnum([" + this.subs.join(", ") + "])";
  }
}

