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

// Port of org.apache.lucene.index.MultiPostingsEnum (Lucene 5.2.1).

import type { BytesRef } from "../util/BytesRef.js";
import { lassert } from "../util/assertions.js";
import { DocIdSetIterator } from "../search/DocIdSetIterator.js";
import type { MultiTermsEnum } from "./MultiTermsEnum.js";
import { PostingsEnum } from "./PostingsEnum.js";
import type { ReaderSlice } from "./ReaderSlice.js";

/** One sub-enum of a {@link MultiPostingsEnum} with its slice. */
export class EnumWithSlice {
  postingsEnum: PostingsEnum | null = null;
  slice: ReaderSlice | null = null;

  toString(): string {
    return String(this.slice) + ":" + String(this.postingsEnum);
  }
}

/**
 * Exposes {@link PostingsEnum}, merged from {@link PostingsEnum} API of sub-segments.
 * @lucene.experimental
 */
export class MultiPostingsEnum extends PostingsEnum {
  private readonly parent: MultiTermsEnum;
  /** @internal package-private in Java */
  readonly subPostingsEnums: (PostingsEnum | null)[];
  private readonly subs: EnumWithSlice[];
  /** @internal package-private in Java */
  numSubs = 0;
  /** @internal package-private in Java */
  upto = 0;
  /** @internal package-private in Java */
  current: PostingsEnum | null = null;
  /** @internal package-private in Java */
  currentBase = 0;
  /** @internal package-private in Java */
  doc = -1;

  /** Sole constructor. @param parent The {@link MultiTermsEnum} that created us. @param subReaderCount How many sub-readers are being merged. */
  constructor(parent: MultiTermsEnum, subReaderCount: number) {
    super();
    this.parent = parent;
    this.subPostingsEnums = new Array<PostingsEnum | null>(subReaderCount).fill(null);
    this.subs = new Array<EnumWithSlice>(subReaderCount);
    for (let i = 0; i < this.subs.length; i++) {
      this.subs[i] = new EnumWithSlice();
    }
  }

  /** Returns {@code true} if this instance can be reused by the provided {@link MultiTermsEnum}. */
  canReuse(parent: MultiTermsEnum): boolean {
    return this.parent === parent;
  }

  /** Re-use and reset this instance on the provided slices. */
  reset(subs: readonly EnumWithSlice[], numSubs: number): MultiPostingsEnum {
    this.numSubs = numSubs;
    for (let i = 0; i < numSubs; i++) {
      this.subs[i].postingsEnum = subs[i].postingsEnum;
      this.subs[i].slice = subs[i].slice;
    }
    this.upto = -1;
    this.doc = -1;
    this.current = null;
    return this;
  }

  /** How many sub-readers we are merging. @see getSubs */
  getNumSubs(): number {
    return this.numSubs;
  }

  /** Returns sub-readers we are merging. */
  getSubs(): readonly EnumWithSlice[] {
    return this.subs;
  }

  freq(): number {
    lassert(() => this.current !== null);
    return this.current!.freq();
  }

  docID(): number {
    return this.doc;
  }

  advance(target: number): number {
    lassert(() => target > this.doc);
    for (;;) {
      if (this.current !== null) {
        let doc: number;
        if (target < this.currentBase) {
          // target was in the previous slice but there was no matching doc after it
          doc = this.current.nextDoc();
        } else {
          doc = this.current.advance(target - this.currentBase);
        }
        if (doc === DocIdSetIterator.NO_MORE_DOCS) {
          this.current = null;
        } else {
          return (this.doc = doc + this.currentBase);
        }
      } else if (this.upto === this.numSubs - 1) {
        return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
      } else {
        this.upto++;
        this.current = this.subs[this.upto].postingsEnum;
        this.currentBase = this.subs[this.upto].slice!.start;
      }
    }
  }

  nextDoc(): number {
    for (;;) {
      if (this.current === null) {
        if (this.upto === this.numSubs - 1) {
          return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
        } else {
          this.upto++;
          this.current = this.subs[this.upto].postingsEnum;
          this.currentBase = this.subs[this.upto].slice!.start;
        }
      }

      const doc = this.current!.nextDoc();
      if (doc !== DocIdSetIterator.NO_MORE_DOCS) {
        return (this.doc = this.currentBase + doc);
      } else {
        this.current = null;
      }
    }
  }

  nextPosition(): number {
    return this.current!.nextPosition();
  }

  startOffset(): number {
    return this.current!.startOffset();
  }

  endOffset(): number {
    return this.current!.endOffset();
  }

  getPayload(): BytesRef | null {
    return this.current!.getPayload();
  }

  cost(): number {
    let cost = 0;
    for (let i = 0; i < this.numSubs; i++) {
      cost += this.subs[i].postingsEnum!.cost();
    }
    return cost;
  }

  override toString(): string {
    return "MultiDocsAndPositionsEnum([" + this.getSubs().join(", ") + "])";
  }
}
