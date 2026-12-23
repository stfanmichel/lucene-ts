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
// Port of org.apache.lucene.search.TopTermsRewrite (Lucene 5.2.1).
// Deviation: java.util.PriorityQueue is the Lucene PriorityQueue (same ordering: the min element by ScoreTerm.compareTo is on top); the set of retained terms is identical because compareTo is a total order.

import type { IndexReader } from "../index/IndexReader.js";
import { Term } from "../index/Term.js";
import { TermContext } from "../index/TermContext.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import { lassert } from "../util/assertions.js";
import type { BytesRef } from "../util/BytesRef.js";
import { BytesRefBuilder } from "../util/BytesRefBuilder.js";
import { PriorityQueue } from "../util/PriorityQueue.js";
import { BoostAttribute } from "./BoostAttribute.js";
import { MaxNonCompetitiveBoostAttribute } from "./MaxNonCompetitiveBoostAttribute.js";
import type { MultiTermQuery } from "./MultiTermQuery.js";
import type { Query } from "./Query.js";
import { bytesKey } from "./ScoringRewrite.js";
import { TermCollectingRewrite, TermCollector } from "./TermCollectingRewrite.js";

function floatCompare(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** @internal */
export class ScoreTerm {
  readonly bytes = new BytesRefBuilder();
  boost = 0;
  readonly termState: TermContext;

  constructor(termState: TermContext) {
    this.termState = termState;
  }

  compareTo(other: ScoreTerm): number {
    if (this.boost === other.boost) return other.bytes.get().compareTo(this.bytes.get());
    return floatCompare(this.boost, other.boost);
  }
}

class ScoreTermQueue extends PriorityQueue<ScoreTerm> {
  constructor(size: number) {
    super(size, false);
  }
  protected lessThan(a: ScoreTerm, b: ScoreTerm): boolean {
    return a.compareTo(b) < 0;
  }
}

/** Base rewrite method for collecting only the top terms via a priority queue. */
export abstract class TopTermsRewrite<Q extends Query> extends TermCollectingRewrite<Q> {
  private readonly size: number;

  /** Create a TopTermsBooleanQueryRewrite for at most <code>size</code> terms. */
  constructor(size: number) {
    super();
    this.size = size;
  }

  /** return the maximum priority queue size */
  getSize(): number {
    return this.size;
  }

  /** return the maximum size of the priority queue (for boolean rewrites this is BooleanQuery#getMaxClauseCount). */
  protected abstract getMaxSize(): number;

  rewrite(reader: IndexReader, query: MultiTermQuery): Q {
    const maxSize = Math.min(this.size, this.getMaxSize());
    const stQueue = new ScoreTermQueue(maxSize + 1);

    this.collectTerms(
      reader,
      query,
      new (class extends TermCollector {
        private readonly maxBoostAtt = this.attributes.addAttribute(MaxNonCompetitiveBoostAttribute);
        private readonly visitedTerms = new Map<string, ScoreTerm>();
        private termsEnum!: TermsEnum;
        private boostAtt!: BoostAttribute;
        private st: ScoreTerm | null = null;

        setNextEnum(termsEnum: TermsEnum): void {
          this.termsEnum = termsEnum;
          if (this.st === null) this.st = new ScoreTerm(new TermContext(this.topReaderContext));
          this.boostAtt = termsEnum.attributes().addAttribute(BoostAttribute);
        }

        collect(bytes: BytesRef): boolean {
          const boost = this.boostAtt.getBoost();

          // make sure within a single seg we always collect terms in order
          // ignore uncompetitive hits
          if (stQueue.size() === maxSize) {
            const t = stQueue.top()!;
            if (boost < t.boost) return true;
            if (boost === t.boost && bytes.compareTo(t.bytes.get()) > 0) return true;
          }
          let t = this.visitedTerms.get(bytesKey(bytes));
          const state = this.termsEnum.termState();
          lassert(() => state !== null);
          if (t !== undefined) {
            // if the term is already in the PQ, only update docFreq of term in PQ
            lassert(() => t!.boost === boost, "boost should be equal in all segment TermsEnums");
            t.termState.register(state, this.readerContext.ord, this.termsEnum.docFreq(), this.termsEnum.totalTermFreq());
          } else {
            // add new entry in PQ, we must clone the term, else it may get overwritten!
            const st = this.st!;
            st.bytes.copyBytes(bytes);
            st.boost = boost;
            this.visitedTerms.set(bytesKey(st.bytes.get()), st);
            lassert(() => st.termState.docFreq() === 0);
            st.termState.register(state, this.readerContext.ord, this.termsEnum.docFreq(), this.termsEnum.totalTermFreq());
            stQueue.add(st);
            // possibly drop entries from queue
            if (stQueue.size() > maxSize) {
              const polled = stQueue.pop()!;
              this.st = polled;
              this.visitedTerms.delete(bytesKey(polled.bytes.get()));
              polled.termState.clear(); // reset the termstate!
            } else {
              this.st = new ScoreTerm(new TermContext(this.topReaderContext));
            }
            lassert(() => stQueue.size() <= maxSize, "the PQ size must be limited to maxSize");
            // set maxBoostAtt with values to help FuzzyTermsEnum to optimize
            if (stQueue.size() === maxSize) {
              t = stQueue.top()!;
              this.maxBoostAtt.setMaxNonCompetitiveBoost(t.boost);
              this.maxBoostAtt.setCompetitiveTerm(t.bytes.get());
            }
          }
          return true;
        }
      })(),
    );

    const q = this.getTopLevelQuery();
    const scoreTerms: ScoreTerm[] = [];
    while (stQueue.size() > 0) scoreTerms.push(stQueue.pop()!);
    scoreTerms.sort((a, b) => a.bytes.get().compareTo(b.bytes.get()));
    this.adjustScoreTerms(reader, scoreTerms);
    for (const st of scoreTerms) {
      const term = new Term(query.getField(), st.bytes.toBytesRef());
      this.addClause(q, term, st.termState.docFreq(), Math.fround(query.getBoost() * st.boost), st.termState); // add to query
    }
    return q;
  }

  /** @internal */
  adjustScoreTerms(_reader: IndexReader, _scoreTerms: ScoreTerm[]): void {}

  override hashCode(): number {
    return Math.imul(31, this.size);
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    return this.size === (obj as TopTermsRewrite<Q>).size;
  }
}
