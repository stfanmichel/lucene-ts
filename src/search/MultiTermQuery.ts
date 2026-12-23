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
// Port of org.apache.lucene.search.MultiTermQuery (Lucene 5.2.1).
// Deviations: RewriteMethod lives in RewriteMethod.ts; the protected/package-private getTermsEnum is public (@internal); the final
// single-argument getTermsEnum(terms) is getTermsEnumDefault(terms).

import { NullPointerException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { Term } from "../index/Term.js";
import { TermContext } from "../index/TermContext.js";
import type { Terms } from "../index/Terms.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import { AttributeSource } from "../util/AttributeSource.js";
import { Float, javaStringHashCode as javaHash } from "../util/JavaNumbers.js";
import { Occur } from "./BooleanClause.js";
import { BooleanQuery } from "./BooleanQuery.js";
import { ConstantScoreQuery } from "./ConstantScoreQuery.js";
import { MultiTermQueryConstantScoreWrapper } from "./MultiTermQueryConstantScoreWrapper.js";
import { Query } from "./Query.js";
import { RewriteMethod } from "./RewriteMethod.js";
import { ScoringRewrite } from "./ScoringRewrite.js";
import { TermQuery } from "./TermQuery.js";
import { ScoreTerm, TopTermsRewrite } from "./TopTermsRewrite.js";

/** A rewrite method that tries to pick the best constant-score rewrite method based on term and document counts from the query. */
class ConstantScoreRewrite extends RewriteMethod {
  rewrite(_reader: IndexReader, query: MultiTermQuery): Query {
    const result = new MultiTermQueryConstantScoreWrapper(query);
    result.setBoost(query.getBoost());
    return result;
  }
}

/** A rewrite method that first translates each term into {@link BooleanClause.Occur#SHOULD} clause in a BooleanQuery, and keeps the scores as computed by the query, but only the top N terms. */
export class TopTermsScoringBooleanQueryRewrite extends TopTermsRewrite<BooleanQuery> {
  constructor(size: number) {
    super(size);
  }
  protected getMaxSize(): number {
    return BooleanQuery.getMaxClauseCount();
  }
  protected getTopLevelQuery(): BooleanQuery {
    return new BooleanQuery(true);
  }
  protected addClause(topLevel: BooleanQuery, term: Term, _docCount: number, boost: number, states: TermContext | null): void {
    const tq = new TermQuery(term, states!);
    tq.setBoost(boost);
    topLevel.add(tq, Occur.SHOULD);
  }
}

function adjustFrequencies(ctx: TermContext, artificialDf: number, artificialTtf: number): TermContext {
  const leaves = ctx.topReaderContext.leaves();
  const len = leaves === null ? 1 : leaves.length;
  const newCtx = new TermContext(ctx.topReaderContext);
  for (let i = 0; i < len; ++i) {
    const termState = ctx.get(i);
    if (termState === null) continue;
    newCtx.register(termState, i);
  }
  newCtx.accumulateStatistics(artificialDf, artificialTtf);
  return newCtx;
}

/** A rewrite method that first translates each term into {@link BooleanClause.Occur#SHOULD} clause in a BooleanQuery, and keeps the scores as computed by the query, but only the top N terms, with document and term frequencies blended. */
export class TopTermsBlendedFreqScoringRewrite extends TopTermsRewrite<BooleanQuery> {
  constructor(size: number) {
    super(size);
  }
  protected getMaxSize(): number {
    return BooleanQuery.getMaxClauseCount();
  }
  protected getTopLevelQuery(): BooleanQuery {
    return new BooleanQuery(true);
  }
  protected addClause(topLevel: BooleanQuery, term: Term, _docCount: number, boost: number, states: TermContext | null): void {
    const tq = new TermQuery(term, states!);
    tq.setBoost(boost);
    topLevel.add(tq, Occur.SHOULD);
  }

  override adjustScoreTerms(reader: IndexReader, scoreTerms: ScoreTerm[]): void {
    if (scoreTerms.length <= 1) return;
    void reader.maxDoc();
    let maxDf = 0;
    let maxTtf = 0;
    for (const scoreTerm of scoreTerms) {
      const ctx = scoreTerm.termState;
      const df = ctx.docFreq();
      maxDf = Math.max(df, maxDf);
      const ttf = ctx.totalTermFreq();
      maxTtf = ttf === -1 || maxTtf === -1 ? -1 : Math.max(ttf, maxTtf);
    }
    if (maxDf === 0) return; // we are done that term doesn't exist at all
    for (let i = 0; i < scoreTerms.length; i++) {
      const ctx = adjustFrequencies(scoreTerms[i]!.termState, maxDf, maxTtf);
      const adjusted = new ScoreTerm(ctx);
      adjusted.boost = scoreTerms[i]!.boost;
      adjusted.bytes.copyBytes(scoreTerms[i]!.bytes);
      scoreTerms[i] = adjusted;
    }
  }
}

/** A rewrite method that first translates each term into {@link BooleanClause.Occur#SHOULD} clause in a BooleanQuery, but the scores are only computed as the boost. */
export class TopTermsBoostOnlyBooleanQueryRewrite extends TopTermsRewrite<BooleanQuery> {
  constructor(size: number) {
    super(size);
  }
  protected getMaxSize(): number {
    return BooleanQuery.getMaxClauseCount();
  }
  protected getTopLevelQuery(): BooleanQuery {
    return new BooleanQuery(true);
  }
  protected addClause(topLevel: BooleanQuery, term: Term, _docFreq: number, boost: number, states: TermContext | null): void {
    const q = new ConstantScoreQuery(new TermQuery(term, states!));
    q.setBoost(boost);
    topLevel.add(q, Occur.SHOULD);
  }
}

/**
 * An abstract {@link Query} that matches documents containing a subset of terms provided by a {@link FilteredTermsEnum} enumeration.
 */
export abstract class MultiTermQuery extends Query {
  protected readonly field: string;
  protected rewriteMethod: RewriteMethod;

  static readonly RewriteMethod = RewriteMethod;
  /** A rewrite method that first creates a private Filter, by visiting each term in sequence and marking all docs for that term. Matching documents are assigned a constant score equal to the query's boost. */
  static readonly CONSTANT_SCORE_REWRITE: RewriteMethod = new ConstantScoreRewrite();
  /** @deprecated Use {@link #CONSTANT_SCORE_REWRITE} instead. */
  static readonly CONSTANT_SCORE_FILTER_REWRITE: RewriteMethod = MultiTermQuery.CONSTANT_SCORE_REWRITE;
  /** A rewrite method that first translates each term into {@link BooleanClause.Occur#SHOULD} clause in a BooleanQuery, and keeps the scores as computed by the query. */
  static readonly SCORING_BOOLEAN_REWRITE: RewriteMethod = ScoringRewrite.SCORING_BOOLEAN_REWRITE;
  /** @deprecated */
  static readonly SCORING_BOOLEAN_QUERY_REWRITE: RewriteMethod = MultiTermQuery.SCORING_BOOLEAN_REWRITE;
  /** Like {@link #SCORING_BOOLEAN_REWRITE} except scores are not computed. */
  static readonly CONSTANT_SCORE_BOOLEAN_REWRITE: RewriteMethod = ScoringRewrite.CONSTANT_SCORE_BOOLEAN_REWRITE;
  /** @deprecated */
  static readonly CONSTANT_SCORE_BOOLEAN_QUERY_REWRITE: RewriteMethod = MultiTermQuery.CONSTANT_SCORE_BOOLEAN_REWRITE;
  static readonly TopTermsScoringBooleanQueryRewrite = TopTermsScoringBooleanQueryRewrite;
  static readonly TopTermsBlendedFreqScoringRewrite = TopTermsBlendedFreqScoringRewrite;
  static readonly TopTermsBoostOnlyBooleanQueryRewrite = TopTermsBoostOnlyBooleanQueryRewrite;

  /** Constructs a query matching terms that cannot be represented with a single Term. */
  constructor(field: string) {
    super();
    if (field === null || field === undefined) throw new NullPointerException("field must not be null");
    this.field = field;
    this.rewriteMethod = MultiTermQuery.CONSTANT_SCORE_REWRITE;
  }

  /** Returns the field name for this query */
  getField(): string {
    return this.field;
  }

  /** Construct the enumeration to be used, expanding the pattern term. This method should only be called if the field exists (ie, implementations can assume the field does exist). This method should not return null (should instead return {@link TermsEnum#EMPTY} if no terms match). The TermsEnum must already be positioned to the first matching term. The given {@link AttributeSource} is passed by the {@link RewriteMethod} to provide attributes, the rewrite method uses to inform about e.g. maximum competitive boosts. @internal */
  abstract getTermsEnum(terms: Terms, atts: AttributeSource): TermsEnum;

  /** Convenience method, if no attributes are needed: this simply passes empty attributes and is equal to <code>getTermsEnum(terms, new AttributeSource())</code> @internal */
  getTermsEnumDefault(terms: Terms): TermsEnum {
    return this.getTermsEnum(terms, new AttributeSource());
  }

  /** To rewrite to a simpler form, instead return a simpler enum from {@link #getTermsEnum(Terms, AttributeSource)}. */
  override rewrite(reader: IndexReader): Query {
    return this.rewriteMethod.rewrite(reader, this);
  }

  /** @see #setRewriteMethod */
  getRewriteMethod(): RewriteMethod {
    return this.rewriteMethod;
  }

  /** Sets the rewrite method to be used when executing the query. You can use one of the four core methods, or implement your own subclass of {@link RewriteMethod}. */
  setRewriteMethod(method: RewriteMethod): void {
    this.rewriteMethod = method;
  }

  override hashCode(): number {
    const prime = 31;
    let result = 1;
    result = (Math.imul(prime, result) + Float.floatToIntBits(this.getBoost())) | 0;
    result = (Math.imul(prime, result) + this.rewriteMethod.hashCode()) | 0;
    if (this.field !== null) {
      result = (Math.imul(prime, result) + javaHash(this.field)) | 0;
    }
    return result;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    const other = obj as MultiTermQuery;
    if (!super.equals(obj)) return false;
    if (!this.rewriteMethod.equals(other.rewriteMethod)) return false;
    return other.field === this.field;
  }
}
