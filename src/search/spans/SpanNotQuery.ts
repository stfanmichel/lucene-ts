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

// Port of org.apache.lucene.search.spans.SpanNotQuery (Lucene 5.2.1).
// Deviation: the Java anonymous FilterSpans returned by getSpans is the module-private class NotSpans.

import { IllegalArgumentException, NullPointerException } from "../../errors.js";
import type { IndexReader } from "../../index/IndexReader.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import type { Bits } from "../../util/Bits.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import type { DocIdSetIterator } from "../DocIdSetIterator.js";
import type { Query } from "../Query.js";
import type { TwoPhaseIterator } from "../TwoPhaseIterator.js";
import { AcceptStatus, FilterSpans } from "./FilterSpans.js";
import { SpanQuery } from "./SpanQuery.js";
import { Spans } from "./Spans.js";
import type { TermContextMap } from "./TermContextMap.js";

const rotl1 = (h: number): number => ((h << 1) | (h >>> 31)) | 0;

class NotSpans extends FilterSpans {
  private lastApproxDoc = -1;
  private lastApproxResult = false;
  private readonly excludeApproximation: DocIdSetIterator | null;

  constructor(
    includeSpans: Spans,
    private readonly excludeSpans: Spans,
    private readonly excludeTwoPhase: TwoPhaseIterator | null,
    private readonly pre: number,
    private readonly post: number,
  ) {
    super(includeSpans);
    this.excludeApproximation = excludeTwoPhase === null ? null : excludeTwoPhase.approximation();
  }

  protected accept(candidate: Spans): AcceptStatus {
    // move to the doc if needed
    const doc = candidate.docID();
    if (doc > this.excludeSpans.docID()) {
      // exclude spans needs to catch up
      if (this.excludeTwoPhase !== null) {
        if (this.excludeApproximation!.advance(doc) === doc) {
          this.lastApproxDoc = doc;
          this.lastApproxResult = this.excludeTwoPhase.matches();
        }
      } else {
        this.excludeSpans.advance(doc);
      }
    } else if (this.excludeTwoPhase !== null && doc === this.excludeSpans.docID() && doc !== this.lastApproxDoc) {
      // excludeSpans already sits on the right doc, but the two-phase approximation was not confirmed yet
      this.lastApproxDoc = doc;
      this.lastApproxResult = this.excludeTwoPhase.matches();
    }

    if (doc !== this.excludeSpans.docID() || (doc === this.lastApproxDoc && this.lastApproxResult === false)) {
      return AcceptStatus.YES;
    }

    if (this.excludeSpans.startPosition() === -1) {
      // init exclude start position if needed
      this.excludeSpans.nextStartPosition();
    }

    while (this.excludeSpans.endPosition() <= candidate.startPosition() - this.pre) {
      // exclude end position is before a possible exclusion
      if (this.excludeSpans.nextStartPosition() === Spans.NO_MORE_POSITIONS) {
        return AcceptStatus.YES; // no more exclude at current doc.
      }
    }

    // exclude end position far enough in current doc, check start position:
    if (candidate.endPosition() + this.post <= this.excludeSpans.startPosition()) {
      return AcceptStatus.YES;
    } else {
      return AcceptStatus.NO;
    }
  }
}

/** Removes matches which overlap with another SpanQuery or which are within x tokens before or y tokens after another SpanQuery. */
export class SpanNotQuery extends SpanQuery {
  private include: SpanQuery;
  private exclude: SpanQuery;
  private readonly pre: number;
  private readonly post: number;

  /** Construct a SpanNotQuery matching spans from <code>include</code> which have no overlap with spans from <code>exclude</code> (within <code>pre</code> tokens before / <code>post</code> tokens after; <code>dist</code> sets both). */
  constructor(include: SpanQuery, exclude: SpanQuery, pre?: number, post?: number) {
    super();
    if (include === null || include === undefined || exclude === null || exclude === undefined) throw new NullPointerException();
    if (pre === undefined) {
      pre = 0;
      post = 0;
    } else if (post === undefined) {
      post = pre; // constructor (include, exclude, dist)
    }
    this.include = include;
    this.exclude = exclude;
    this.pre = pre >= 0 ? pre | 0 : 0;
    this.post = post >= 0 ? post | 0 : 0;

    if (include.getField() !== null && exclude.getField() !== null && include.getField() !== exclude.getField()) throw new IllegalArgumentException("Clauses must have same field.");
  }

  /** Return the SpanQuery whose matches are filtered. */
  getInclude(): SpanQuery {
    return this.include;
  }

  /** Return the SpanQuery whose matches must not overlap those returned. */
  getExclude(): SpanQuery {
    return this.exclude;
  }

  getField(): string | null {
    return this.include.getField();
  }

  extractTerms(terms: Set<Term>): void {
    this.include.extractTerms(terms);
  }

  toStringField(field: string): string {
    let buffer = "";
    buffer += "spanNot(";
    buffer += this.include.toString(field);
    buffer += ", ";
    buffer += this.exclude.toString(field);
    buffer += ", ";
    buffer += String(this.pre);
    buffer += ", ";
    buffer += String(this.post);
    buffer += ")";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  override clone(): SpanNotQuery {
    const spanNotQuery = new SpanNotQuery(this.include.clone() as SpanQuery, this.exclude.clone() as SpanQuery, this.pre, this.post);
    spanNotQuery.setBoost(this.getBoost());
    return spanNotQuery;
  }

  getSpans(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans | null {
    const includeSpans = this.include.getSpans(context, acceptDocs, termContexts);
    if (includeSpans === null) {
      return null;
    }

    const excludeSpans = this.exclude.getSpans(context, acceptDocs, termContexts);
    if (excludeSpans === null) {
      return includeSpans;
    }

    const excludeTwoPhase = excludeSpans.asTwoPhaseIterator();
    return new NotSpans(includeSpans, excludeSpans, excludeTwoPhase, this.pre, this.post);
  }

  override rewrite(reader: IndexReader): Query {
    let clone: SpanNotQuery | null = null;

    const rewrittenInclude = this.include.rewrite(reader) as SpanQuery;
    if (rewrittenInclude !== this.include) {
      clone = this.clone();
      clone.include = rewrittenInclude;
    }
    const rewrittenExclude = this.exclude.rewrite(reader) as SpanQuery;
    if (rewrittenExclude !== this.exclude) {
      if (clone === null) clone = this.clone();
      clone.exclude = rewrittenExclude;
    }

    if (clone !== null) {
      return clone; // some clauses rewrote
    } else {
      return this; // no clauses rewrote
    }
  }

  /** Returns true iff <code>o</code> is equal to this. */
  override equals(o: unknown): boolean {
    if (!super.equals(o)) return false;

    const other = o as SpanNotQuery;
    return this.include.equals(other.include) && this.exclude.equals(other.exclude) && this.pre === other.pre && this.post === other.post;
  }

  override hashCode(): number {
    let h = super.hashCode();
    h = rotl1(h);
    h ^= this.include.hashCode();
    h = rotl1(h);
    h ^= this.exclude.hashCode();
    h = rotl1(h);
    h ^= this.pre;
    h = rotl1(h);
    h ^= this.post;
    return h;
  }
}
