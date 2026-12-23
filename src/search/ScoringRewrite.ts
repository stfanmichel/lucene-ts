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
// Port of org.apache.lucene.search.ScoringRewrite (Lucene 5.2.1).
// Deviation: the BytesRefHash/parallel arrays are replaced by a Map keyed by the term bytes; terms are sorted in UTF-8 order afterwards, as in Java.

import type { IndexReader } from "../index/IndexReader.js";
import { Term } from "../index/Term.js";
import { TermContext } from "../index/TermContext.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import { lassert } from "../util/assertions.js";
import { BytesRef } from "../util/BytesRef.js";
import { Occur } from "./BooleanClause.js";
import { BooleanQuery, TooManyClauses } from "./BooleanQuery.js";
import { BoostAttribute } from "./BoostAttribute.js";
import { ConstantScoreQuery } from "./ConstantScoreQuery.js";
import type { MultiTermQuery } from "./MultiTermQuery.js";
import type { Query } from "./Query.js";
import { RewriteMethod } from "./RewriteMethod.js";
import { TermCollectingRewrite, TermCollector } from "./TermCollectingRewrite.js";
import { TermQuery } from "./TermQuery.js";

/** @internal key for a byte sequence */
export function bytesKey(b: BytesRef): string {
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b.bytes[b.offset + i]!);
  return s;
}

/** Base rewrite method that translates each term into a query clause in a {@link BooleanQuery}, and keeps the scores as computed by the query. */
export abstract class ScoringRewrite<Q extends Query> extends TermCollectingRewrite<Q> {
  /** A rewrite method that first translates each term into {@link BooleanClause.Occur#SHOULD} clause in a BooleanQuery, and keeps the scores as computed by the query. */
  static readonly SCORING_BOOLEAN_REWRITE: ScoringRewrite<BooleanQuery> = new (class extends ScoringRewrite<BooleanQuery> {
    protected getTopLevelQuery(): BooleanQuery {
      return new BooleanQuery(true);
    }

    protected addClause(topLevel: BooleanQuery, term: Term, _docCount: number, boost: number, states: TermContext | null): void {
      const tq = new TermQuery(term, states!);
      tq.setBoost(boost);
      topLevel.add(tq, Occur.SHOULD);
    }

    protected checkMaxClauseCount(count: number): void {
      if (count > BooleanQuery.getMaxClauseCount()) throw new TooManyClauses();
    }
  })();

  /** Like {@link #SCORING_BOOLEAN_REWRITE} except scores are not computed. Instead, each matching document receives a constant score equal to the query's boost. */
  static readonly CONSTANT_SCORE_BOOLEAN_REWRITE: RewriteMethod = new (class extends RewriteMethod {
    rewrite(reader: IndexReader, query: MultiTermQuery): Query {
      const bq = ScoringRewrite.SCORING_BOOLEAN_REWRITE.rewrite(reader, query);
      // strip the scores off
      const result = new ConstantScoreQuery(bq);
      result.setBoost(query.getBoost());
      return result;
    }
  })();

  /** This method is called after every new term to check if the number of max clauses (e.g. in BooleanQuery) is not exceeded. */
  protected abstract checkMaxClauseCount(count: number): void;

  rewrite(reader: IndexReader, query: MultiTermQuery): Q {
    const result = this.getTopLevelQuery();
    const col = new ParallelArraysTermCollector(this);
    this.collectTerms(reader, query, col);

    const size = col.terms.size;
    if (size > 0) {
      const entries = [...col.terms.values()];
      entries.sort((a, b) => a.term.compareTo(b.term));
      for (const e of entries) {
        const term = new Term(query.getField(), e.term);
        lassert(() => e.termState.hasOnlyRealTerms() === false || reader.docFreq(term) === e.termState.docFreq());
        this.addClause(result, term, e.termState.docFreq(), Math.fround(query.getBoost() * e.boost), e.termState);
      }
    }
    return result;
  }
}

class ParallelArraysTermCollector extends TermCollector {
  readonly terms = new Map<string, { term: BytesRef; boost: number; termState: TermContext }>();
  private termsEnum!: TermsEnum;
  private boostAtt!: BoostAttribute;

  constructor(private readonly outer: ScoringRewrite<Query>) {
    super();
  }

  setNextEnum(termsEnum: TermsEnum): void {
    this.termsEnum = termsEnum;
    this.boostAtt = termsEnum.attributes().addAttribute(BoostAttribute);
  }

  collect(bytes: BytesRef): boolean {
    const key = bytesKey(bytes);
    const state = this.termsEnum.termState();
    lassert(() => state !== null);
    const existing = this.terms.get(key);
    if (existing !== undefined) {
      existing.termState.register(state, this.readerContext.ord, this.termsEnum.docFreq(), this.termsEnum.totalTermFreq());
      lassert(() => existing.boost === this.boostAtt.getBoost(), "boost should be equal in all segment TermsEnums");
    } else {
      this.terms.set(key, {
        term: BytesRef.deepCopyOf(bytes),
        boost: this.boostAtt.getBoost(),
        termState: new TermContext(this.topReaderContext, state, this.readerContext.ord, this.termsEnum.docFreq(), this.termsEnum.totalTermFreq()),
      });
      // @ts-expect-error protected access within the same package in Java
      this.outer.checkMaxClauseCount(this.terms.size);
    }
    return true;
  }
}

