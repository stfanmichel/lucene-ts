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

// Port of org.apache.lucene.search.DisjunctionMaxQuery (Lucene 5.2.1). Java floats are rounded with Math.fround.
// Deviation: the Java inner class DisjunctionMaxWeight is a module-private class; ArrayList.hashCode() is computed from the disjuncts' hashCodes.

import { NullPointerException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Term } from "../index/Term.js";
import type { Bits } from "../util/Bits.js";
import { Float, floatToString } from "../util/JavaNumbers.js";
import { BooleanQuery } from "./BooleanQuery.js";
import { DisjunctionMaxScorer } from "./DisjunctionMaxScorer.js";
import { Explanation } from "./Explanation.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import type { Scorer } from "./Scorer.js";
import { Weight } from "./Weight.js";

/**
 * A query that generates the union of documents produced by its subqueries, and that scores each document with the maximum score for that document as produced by any subquery, plus a tie breaking increment for any additional matching subqueries.
 */
export class DisjunctionMaxQuery extends Query implements Iterable<Query> {
  /** The subqueries */
  private disjuncts: Query[] = [];

  /** Multiple of the score of non-maximum disjuncts added into our final score. Non-zero values support tie-breaking. */
  private tieBreakerMultiplier = 0.0;

  /** Creates a new empty DisjunctionMaxQuery. Use add() to add the subqueries. */
  constructor(tieBreakerMultiplier: number);
  /** Creates a new DisjunctionMaxQuery */
  constructor(disjuncts: Iterable<Query>, tieBreakerMultiplier: number);
  constructor(arg: number | Iterable<Query>, tieBreakerMultiplier?: number) {
    super();
    if (typeof arg === "number") {
      this.tieBreakerMultiplier = Math.fround(arg);
    } else {
      if (arg === null || arg === undefined) throw new NullPointerException("Collection of Querys must not be null");
      this.tieBreakerMultiplier = Math.fround(tieBreakerMultiplier!);
      this.add(arg);
    }
  }

  /** Add a subquery to this disjunction */
  add(query: Query): void;
  /** Add a collection of disjuncts to this disjunction via Iterable */
  add(disjuncts: Iterable<Query>): void;
  add(arg: Query | Iterable<Query>): void {
    if (arg === null || arg === undefined) throw new NullPointerException("Query must not be null");
    if (arg instanceof Query) {
      this.disjuncts.push(arg);
    } else {
      this.disjuncts.push(...arg);
    }
  }

  /** An Iterator&lt;Query&gt; over the disjuncts */
  [Symbol.iterator](): Iterator<Query> {
    return this.disjuncts[Symbol.iterator]();
  }

  /** @return the disjuncts. */
  getDisjuncts(): Query[] {
    return this.disjuncts;
  }

  /** @return tie breaker value for multiple matches. */
  getTieBreakerMultiplier(): number {
    return this.tieBreakerMultiplier;
  }

  override createWeight(searcher: IndexSearcher, needsScores: boolean): Weight {
    return new DisjunctionMaxWeight(this, searcher, needsScores);
  }

  /** Optimize our representation and our subqueries representations */
  override rewrite(reader: IndexReader): Query {
    const numDisjunctions = this.disjuncts.length;
    if (numDisjunctions === 1) {
      const singleton = this.disjuncts[0]!;
      let result = singleton.rewrite(reader);
      if (Math.fround(this.getBoost()) !== 1.0) {
        if (result === singleton) result = result.clone();
        result.setBoost(Math.fround(this.getBoost() * result.getBoost()));
      }
      return result;
    }
    let clone: DisjunctionMaxQuery | null = null;
    for (let i = 0; i < numDisjunctions; i++) {
      const clause = this.disjuncts[i]!;
      const rewrite = clause.rewrite(reader);
      if (rewrite !== clause) {
        if (clone === null) clone = this.clone();
        clone.disjuncts[i] = rewrite;
      }
    }
    if (clone !== null) return clone;
    else return this;
  }

  /** Create a shallow copy of us -- used in rewriting if necessary */
  override clone(): DisjunctionMaxQuery {
    const clone = super.clone() as DisjunctionMaxQuery;
    clone.disjuncts = [...this.disjuncts];
    return clone;
  }

  /** Prettyprint us. */
  toStringField(field: string): string {
    let buffer = "";
    buffer += "(";
    const numDisjunctions = this.disjuncts.length;
    for (let i = 0; i < numDisjunctions; i++) {
      const subquery = this.disjuncts[i]!;
      if (subquery instanceof BooleanQuery) {
        // wrap sub-bools in parens
        buffer += "(";
        buffer += subquery.toString(field);
        buffer += ")";
      } else buffer += subquery.toString(field);
      if (i !== numDisjunctions - 1) buffer += " | ";
    }
    buffer += ")";
    if (this.tieBreakerMultiplier !== 0.0) {
      buffer += "~";
      buffer += floatToString(this.tieBreakerMultiplier);
    }
    if (Math.fround(this.getBoost()) !== 1.0) {
      buffer += "^";
      buffer += floatToString(this.getBoost());
    }
    return buffer;
  }

  /** Return true iff we represent the same query as o */
  override equals(o: unknown): boolean {
    if (!(o instanceof DisjunctionMaxQuery)) return false;
    return super.equals(o) && this.tieBreakerMultiplier === o.tieBreakerMultiplier && this.disjuncts.length === o.disjuncts.length && this.disjuncts.every((d, i) => d.equals(o.disjuncts[i]));
  }

  /** Compute a hash code for hashing us */
  override hashCode(): number {
    let dh = 1;
    for (const d of this.disjuncts) dh = (Math.imul(31, dh) + d.hashCode()) | 0;
    return (Float.floatToIntBits(this.getBoost()) + Float.floatToIntBits(this.tieBreakerMultiplier) + dh) | 0;
  }
}

/** Expert: the Weight for DisjunctionMaxQuery, used to normalize, score and explain these queries. */
class DisjunctionMaxWeight extends Weight {
  /** The Weights for our subqueries, in 1-1 correspondence with disjuncts */
  protected readonly weights: Weight[] = [];
  private readonly needsScores: boolean;
  private readonly q: DisjunctionMaxQuery;

  /** Construct the Weight for this Query searched by searcher. Recursively construct subquery weights. */
  constructor(q: DisjunctionMaxQuery, searcher: IndexSearcher, needsScores: boolean) {
    super(q);
    this.q = q;
    for (const disjunctQuery of q.getDisjuncts()) {
      this.weights.push(disjunctQuery.createWeight(searcher, needsScores));
    }
    this.needsScores = needsScores;
  }

  extractTerms(terms: Set<Term>): void {
    for (const weight of this.weights) {
      weight.extractTerms(terms);
    }
  }

  /** Compute the sub of squared weights of us applied to our subqueries. Used for normalization. */
  getValueForNormalization(): number {
    let max = 0.0;
    let sum = 0.0;
    for (const currentWeight of this.weights) {
      const sub = currentWeight.getValueForNormalization();
      sum = Math.fround(sum + sub);
      max = Math.max(max, sub);
    }
    const boost = this.q.getBoost();
    const t = this.q.getTieBreakerMultiplier();
    // (((sum - max) * t * t) + max) * boost * boost
    let v = Math.fround(Math.fround(Math.fround(sum - max) * t) * t);
    v = Math.fround(v + max);
    v = Math.fround(v * boost);
    return Math.fround(v * boost);
  }

  /** Apply the computed normalization factor to our subqueries */
  normalize(norm: number, topLevelBoost: number): void {
    topLevelBoost = Math.fround(topLevelBoost * this.q.getBoost()); // Incorporate our boost
    for (const wt of this.weights) {
      wt.normalize(norm, topLevelBoost);
    }
  }

  /** Create the scorer used to score our associated DisjunctionMaxQuery */
  scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
    const scorers: Scorer[] = [];
    for (const w of this.weights) {
      // we will advance() subscorers
      const subScorer = w.scorer(context, acceptDocs);
      if (subScorer !== null) {
        scorers.push(subScorer);
      }
    }
    if (scorers.length === 0) {
      // no sub-scorers had any documents
      return null;
    } else if (scorers.length === 1) {
      // only one sub-scorer in this segment
      return scorers[0]!;
    } else {
      return new DisjunctionMaxScorer(this, this.q.getTieBreakerMultiplier(), scorers, this.needsScores);
    }
  }

  /** Explain the score we computed for doc */
  explain(context: LeafReaderContext, doc: number): Explanation {
    let match = false;
    let max = 0.0;
    let sum = 0.0;
    const subs: Explanation[] = [];
    for (const wt of this.weights) {
      const e = wt.explain(context, doc);
      if (e.isMatch()) {
        match = true;
        subs.push(e);
        sum = Math.fround(sum + e.getValue());
        max = Math.max(max, e.getValue());
      }
    }
    const t = this.q.getTieBreakerMultiplier();
    if (match) {
      const score = Math.fround(max + Math.fround(Math.fround(sum - max) * t));
      const desc = t === 0.0 ? "max of:" : "max plus " + floatToString(t) + " times others of:";
      return Explanation.match(score, desc, ...subs);
    } else {
      return Explanation.noMatch("No matching clause");
    }
  }
}
