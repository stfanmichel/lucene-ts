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
// Port of org.apache.lucene.search.MultiTermQueryConstantScoreWrapper (Lucene 5.2.1).

import { NullPointerException } from "../errors.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { PostingsEnum } from "../index/PostingsEnum.js";
import { Term } from "../index/Term.js";
import { TermContext } from "../index/TermContext.js";
import type { TermState } from "../index/TermState.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import { lassert } from "../util/assertions.js";
import { BitDocIdSetBuilder } from "../util/BitDocIdSet.js";
import type { BitDocIdSet } from "../util/BitDocIdSet.js";
import type { Bits } from "../util/Bits.js";
import { BytesRef } from "../util/BytesRef.js";
import { Occur } from "./BooleanClause.js";
import { BooleanQuery } from "./BooleanQuery.js";
import type { BulkScorer } from "./BulkScorer.js";
import { ConstantScoreQuery } from "./ConstantScoreQuery.js";
import { ConstantScoreScorer } from "./ConstantScoreScorer.js";
import { ConstantScoreWeight } from "./ConstantScoreWeight.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import type { MultiTermQuery } from "./MultiTermQuery.js";
import { Query } from "./Query.js";
import type { Scorer } from "./Scorer.js";
import { TermQuery } from "./TermQuery.js";
import { DefaultBulkScorer } from "./Weight.js";
import type { Weight } from "./Weight.js";

/** This class also provides the functionality behind {@link MultiTermQuery#CONSTANT_SCORE_REWRITE}. It tries to rewrite per-segment as a boolean query that returns a constant score and otherwise fills a DocIdSet with matches and builds a Scorer on top of this DocIdSet. */
export class MultiTermQueryConstantScoreWrapper<Q extends MultiTermQuery> extends Query {
  // mtq-like queries can consume a lot of memory, so we cap the number of terms
  private static readonly BOOLEAN_REWRITE_TERM_COUNT_THRESHOLD = 16;

  protected readonly query: Q;

  /** Wrap a {@link MultiTermQuery} as a Filter. */
  constructor(query: Q) {
    super();
    if (query === null || query === undefined) throw new NullPointerException();
    this.query = query;
  }

  toStringField(field: string): string {
    // query.toString should be ok for the filter, too, if the query boost is 1.0f
    return this.query.toString(field);
  }

  override equals(o: unknown): boolean {
    if (super.equals(o) === false) return false;
    const that = o as MultiTermQueryConstantScoreWrapper<MultiTermQuery>;
    return this.query.equals(that.query) && this.getBoost() === that.getBoost();
  }

  override hashCode(): number {
    return (Math.imul(31, super.hashCode()) + this.query.hashCode()) | 0;
  }

  /** Returns the field name for this query */
  getField(): string {
    return this.query.getField();
  }

  override createWeight(searcher: IndexSearcher, needsScores: boolean): Weight {
    const query = this.query;
    return new (class extends ConstantScoreWeight {
      constructor(q: Query) {
        super(q);
      }

      /** Try to collect terms from the given terms enum and return true iff all terms could be collected. If {@code false} is returned, the enum is left positioned on the next term. */
      private collectTerms(_context: LeafReaderContext, termsEnum: TermsEnum, terms: TermAndState[]): boolean {
        const threshold = Math.min(MultiTermQueryConstantScoreWrapper.BOOLEAN_REWRITE_TERM_COUNT_THRESHOLD, BooleanQuery.getMaxClauseCount());
        for (let i = 0; i < threshold; ++i) {
          const term = termsEnum.next();
          if (term === null) return true;
          const state = termsEnum.termState();
          if (state.isRealTerm() === false) {
            // TermQuery does not accept fake terms for now
            return false;
          }
          terms.push(new TermAndState(BytesRef.deepCopyOf(term), state, termsEnum.docFreq(), termsEnum.totalTermFreq()));
        }
        return termsEnum.next() === null;
      }

      /** On the given leaf context, try to either rewrite to a disjunction if there are few terms, or build a bitset containing matching docs. */
      private rewrite(context: LeafReaderContext, acceptDocs: Bits | null): WeightOrBitSet {
        const terms = context.reader().terms(query.getField());
        if (terms === null) {
          // field does not exist
          return new WeightOrBitSet(null, null);
        }

        const termsEnum = query.getTermsEnumDefault(terms);
        lassert(() => termsEnum !== null);

        let docs: PostingsEnum | null = null;

        const collectedTerms: TermAndState[] = [];
        if (this.collectTerms(context, termsEnum, collectedTerms)) {
          // build a boolean query
          const bq = new BooleanQuery();
          for (const t of collectedTerms) {
            const termContext = new TermContext(searcher.getTopReaderContext());
            termContext.register(t.state, context.ord, t.docFreq, t.totalTermFreq);
            bq.add(new TermQuery(new Term(query.getField(), t.term), termContext), Occur.SHOULD); // add to query
          }
          const q = new ConstantScoreQuery(bq);
          q.setBoost(this.score());
          return new WeightOrBitSet(searcher.rewrite(q).createWeight(searcher, needsScores), null);
        }

        // Too many terms: go back to the terms we already collected and start building the bit set
        const builder = new BitDocIdSetBuilder(context.reader().maxDoc());
        if (collectedTerms.length > 0) {
          const termsEnum2 = terms.iterator();
          for (const t of collectedTerms) {
            // no need to defend against ghost terms since we are only called on terms that are in the index
            termsEnum2.seekExact(t.term, t.state);
            docs = termsEnum2.postings(acceptDocs, docs, PostingsEnum.NONE);
            builder.or(docs!);
          }
        }

        // Then keep filling the bit set with remaining terms
        do {
          docs = termsEnum.postings(acceptDocs, docs, PostingsEnum.NONE);
          builder.or(docs!);
        } while (termsEnum.next() !== null);

        return new WeightOrBitSet(null, builder.build());
      }

      private scorerOf(set: BitDocIdSet | null): Scorer | null {
        if (set === null) return null;
        const disi = set.iterator();
        if (disi === null) return null;
        return new ConstantScoreScorer(this, this.score(), disi);
      }

      override bulkScorer(context: LeafReaderContext, acceptDocs: Bits | null): BulkScorer | null {
        const weightOrBitSet = this.rewrite(context, acceptDocs);
        if (weightOrBitSet.weight !== null) {
          return weightOrBitSet.weight.bulkScorer(context, acceptDocs);
        }
        const scorer = this.scorerOf(weightOrBitSet.bitset);
        if (scorer === null) return null;
        return new DefaultBulkScorer(scorer);
      }

      scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
        const weightOrBitSet = this.rewrite(context, acceptDocs);
        if (weightOrBitSet.weight !== null) {
          return weightOrBitSet.weight.scorer(context, acceptDocs);
        }
        return this.scorerOf(weightOrBitSet.bitset);
      }
    })(this);
  }
}

class TermAndState {
  constructor(
    readonly term: BytesRef,
    readonly state: TermState,
    readonly docFreq: number,
    readonly totalTermFreq: number,
  ) {}
}

class WeightOrBitSet {
  constructor(
    readonly weight: Weight | null,
    readonly bitset: BitDocIdSet | null,
  ) {}
}
