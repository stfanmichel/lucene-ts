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

// Port of org.apache.lucene.search.spans.SpanMultiTermQueryWrapper (Lucene 5.2.1). Java floats are rounded with Math.fround.
// Deviations: the nested classes SpanRewriteMethod / TopTermsSpanBooleanQueryRewrite and the constant SCORING_SPAN_QUERY_REWRITE are module-level
// declarations re-exposed as statics of the wrapper; the anonymous delegates are module-level classes (class identity matters for equals()).

import { IllegalStateException, NullPointerException, UnsupportedOperationException } from "../../errors.js";
import type { IndexReader } from "../../index/IndexReader.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import type { TermContext } from "../../index/TermContext.js";
import type { Bits } from "../../util/Bits.js";
import { Float } from "../../util/JavaNumbers.js";
import { MultiTermQuery } from "../MultiTermQuery.js";
import { Query } from "../Query.js";
import { RewriteMethod } from "../RewriteMethod.js";
import { ScoringRewrite } from "../ScoringRewrite.js";
import { TopTermsRewrite } from "../TopTermsRewrite.js";
import { SpanOrQuery } from "./SpanOrQuery.js";
import { SpanQuery } from "./SpanQuery.js";
import { SpanTermQuery } from "./SpanTermQuery.js";
import type { Spans } from "./Spans.js";
import type { TermContextMap } from "./TermContextMap.js";

/** Abstract class that defines how the query is rewritten. */
export abstract class SpanRewriteMethod extends RewriteMethod {
  abstract override rewrite(reader: IndexReader, query: MultiTermQuery): SpanQuery;
}

class ScoringSpanDelegate extends ScoringRewrite<SpanOrQuery> {
  protected getTopLevelQuery(): SpanOrQuery {
    return new SpanOrQuery();
  }

  protected checkMaxClauseCount(_count: number): void {}

  protected addClause(topLevel: SpanOrQuery, term: Term, _docCount: number, boost: number, _states: TermContext | null): void {
    const q = new SpanTermQuery(term);
    q.setBoost(boost);
    topLevel.addClause(q);
  }
}

class ScoringSpanQueryRewrite extends SpanRewriteMethod {
  private readonly delegate = new ScoringSpanDelegate();

  rewrite(reader: IndexReader, query: MultiTermQuery): SpanQuery {
    return this.delegate.rewrite(reader, query);
  }
}

/** A rewrite method that first translates each term into a SpanTermQuery in a {@link SpanOrQuery}, and keeps the scores as computed by the query. */
export const SCORING_SPAN_QUERY_REWRITE: SpanRewriteMethod = new ScoringSpanQueryRewrite();

class TopTermsSpanDelegate extends TopTermsRewrite<SpanOrQuery> {
  protected getMaxSize(): number {
    return 2147483647;
  }

  protected getTopLevelQuery(): SpanOrQuery {
    return new SpanOrQuery();
  }

  protected addClause(topLevel: SpanOrQuery, term: Term, _docFreq: number, boost: number, _states: TermContext | null): void {
    const q = new SpanTermQuery(term);
    q.setBoost(boost);
    topLevel.addClause(q);
  }
}

/** A rewrite method that first translates each term into a SpanTermQuery in a {@link SpanOrQuery}, and keeps the scores as computed by the query, but only the top N terms. */
export class TopTermsSpanBooleanQueryRewrite extends SpanRewriteMethod {
  private readonly delegate: TopTermsRewrite<SpanOrQuery>;

  /** Create a TopTermsSpanBooleanQueryRewrite for at most <code>size</code> terms. */
  constructor(size: number) {
    super();
    this.delegate = new TopTermsSpanDelegate(size);
  }

  /** return the maximum priority queue size */
  getSize(): number {
    return this.delegate.getSize();
  }

  rewrite(reader: IndexReader, query: MultiTermQuery): SpanQuery {
    return this.delegate.rewrite(reader, query);
  }

  override hashCode(): number {
    return Math.imul(31, this.delegate.hashCode());
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    const other = obj as TopTermsSpanBooleanQueryRewrite;
    return this.delegate.equals(other.delegate);
  }
}

/** Wraps any {@link MultiTermQuery} as a {@link SpanQuery}, so it can be nested within other SpanQuery classes. */
export class SpanMultiTermQueryWrapper<Q extends MultiTermQuery> extends SpanQuery {
  static readonly SpanRewriteMethod = SpanRewriteMethod;
  static readonly SCORING_SPAN_QUERY_REWRITE = SCORING_SPAN_QUERY_REWRITE;
  static readonly TopTermsSpanBooleanQueryRewrite = TopTermsSpanBooleanQueryRewrite;

  protected readonly query: Q;

  /** Create a new SpanMultiTermQueryWrapper. */
  constructor(query: Q) {
    super();
    if (query === null || query === undefined) throw new NullPointerException();
    this.query = query;

    const method = query.getRewriteMethod();
    if (method instanceof TopTermsRewrite) {
      const pqsize = method.getSize();
      this.setRewriteMethod(new TopTermsSpanBooleanQueryRewrite(pqsize));
    } else {
      this.setRewriteMethod(SCORING_SPAN_QUERY_REWRITE);
    }
  }

  extractTerms(_terms: Set<Term>): void {
    throw new IllegalStateException("Rewrite first");
  }

  /** Expert: returns the rewriteMethod */
  getRewriteMethod(): SpanRewriteMethod {
    const m = this.query.getRewriteMethod();
    if (!(m instanceof SpanRewriteMethod)) throw new UnsupportedOperationException("You can only use SpanMultiTermQueryWrapper with a suitable SpanRewriteMethod.");
    return m;
  }

  /** Expert: sets the rewrite method. This only makes sense to be a span rewrite method. */
  setRewriteMethod(rewriteMethod: SpanRewriteMethod): void {
    this.query.setRewriteMethod(rewriteMethod);
  }

  getSpans(_context: LeafReaderContext, _acceptDocs: Bits | null, _termContexts: TermContextMap): Spans | null {
    throw new UnsupportedOperationException("Query should have been rewritten");
  }

  getField(): string {
    return this.query.getField();
  }

  /** Returns the wrapped query */
  getWrappedQuery(): Query {
    return this.query;
  }

  toStringField(field: string): string {
    let builder = "";
    builder += "SpanMultiTermQueryWrapper(";
    builder += this.query.toString(field);
    builder += ")";
    if (Math.fround(this.getBoost()) !== 1.0) {
      builder += "^";
      builder += Float.toString(this.getBoost());
    }
    return builder;
  }

  override rewrite(reader: IndexReader): Query {
    const q = this.query.rewrite(reader);
    if (!(q instanceof SpanQuery)) throw new UnsupportedOperationException("You can only use SpanMultiTermQueryWrapper with a suitable SpanRewriteMethod.");
    q.setBoost(Math.fround(q.getBoost() * this.getBoost())); // multiply boost
    return q;
  }

  override hashCode(): number {
    const prime = 31;
    let result = super.hashCode();
    result = (Math.imul(prime, result) + this.query.hashCode()) | 0;
    return result;
  }

  override equals(obj: unknown): boolean {
    if (!super.equals(obj)) {
      return false;
    }
    const other = obj as SpanMultiTermQueryWrapper<MultiTermQuery>;
    return this.query.equals(other.query);
  }
}
