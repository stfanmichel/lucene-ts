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

// Port of org.apache.lucene.search.BooleanQuery (Lucene 5.2.1).
// Deviation: the Java Iterable<BooleanClause> is a JS iterable; TooManyClauses is exported at module level and also reachable
// as BooleanQuery.TooManyClauses.

import { IllegalArgumentException, NullPointerException, RuntimeException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { BooleanClause, Occur, occurToString } from "./BooleanClause.js";
import { BooleanWeight } from "./BooleanWeight.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import type { Weight } from "./Weight.js";

/** Thrown when an attempt is made to add more than {@link #getMaxClauseCount()} clauses. */
export class TooManyClauses extends RuntimeException {
  constructor() {
    super("maxClauseCount is set to " + BooleanQuery.getMaxClauseCount());
    this.name = "TooManyClauses";
  }
}

let maxClauseCount = 1024;

/**
 * A Query that matches documents matching boolean combinations of other queries, e.g. {@link TermQuery}s,
 * {@link PhraseQuery}s or other BooleanQuerys.
 */
export class BooleanQuery extends Query implements Iterable<BooleanClause> {
  static readonly TooManyClauses = TooManyClauses;

  /** Return the maximum number of clauses permitted, 1024 by default. */
  static getMaxClauseCount(): number {
    return maxClauseCount;
  }

  /** Set the maximum number of clauses permitted per BooleanQuery. Default value is 1024. */
  static setMaxClauseCount(n: number): void {
    if (n < 1) {
      throw new IllegalArgumentException("maxClauseCount must be >= 1");
    }
    maxClauseCount = n;
  }

  private clauses_: BooleanClause[] = [];
  private readonly disableCoord: boolean;

  /** Constructs an empty boolean query, with coord enabled (or disabled, see below). */
  constructor(disableCoord: boolean = false) {
    super();
    this.disableCoord = disableCoord;
  }

  /** Returns true iff {@link Similarity#coord(int,int)} is disabled in scoring for this query instance. */
  isCoordDisabled(): boolean {
    return this.disableCoord;
  }

  /** Specifies a minimum number of the optional BooleanClauses which must be satisfied. */
  setMinimumNumberShouldMatch(min: number): void {
    this.minNrShouldMatch = min;
  }

  protected minNrShouldMatch = 0;

  /** Gets the minimum number of the optional BooleanClauses which must be satisfied. */
  getMinimumNumberShouldMatch(): number {
    return this.minNrShouldMatch;
  }

  /** Adds a clause to a boolean query. */
  add(query: Query, occur: Occur): void;
  add(clause: BooleanClause): void;
  add(a: Query | BooleanClause, occur?: Occur): void {
    if (a instanceof BooleanClause) {
      if (a === null) throw new NullPointerException("BooleanClause must not be null");
      if (this.clauses_.length >= maxClauseCount) {
        throw new TooManyClauses();
      }
      this.clauses_.push(a);
    } else {
      this.add(new BooleanClause(a, occur!));
    }
  }

  /** Returns the set of clauses in this query. */
  getClauses(): BooleanClause[] {
    return [...this.clauses_];
  }

  /** Returns the list of clauses in this query. */
  clauses(): BooleanClause[] {
    return this.clauses_;
  }

  /** Returns an iterator on the clauses in this query. */
  [Symbol.iterator](): Iterator<BooleanClause> {
    return this.clauses().values();
  }

  private static downgradeMustClauseToFilter(bq: BooleanQuery): BooleanQuery {
    const clone = bq.clone();
    clone.clauses_.length = 0;
    for (const clause of bq.clauses()) {
      if (clause.getOccur() === Occur.MUST) {
        clone.add(clause.getQuery(), Occur.FILTER);
      } else {
        clone.add(clause);
      }
    }
    return clone;
  }

  override createWeight(searcher: IndexSearcher, needsScores: boolean): Weight {
    let query: BooleanQuery = this;
    if (needsScores === false) {
      query = BooleanQuery.downgradeMustClauseToFilter(query);
    }
    return new BooleanWeight(query, searcher, needsScores, this.disableCoord);
  }

  override rewrite(reader: IndexReader): Query {
    if (this.minNrShouldMatch === 0 && this.clauses_.length === 1) {
      // optimize 1-clause queries
      const c = this.clauses_[0]!;
      if (!c.isProhibited()) {
        // just return clause
        let query = c.getQuery().rewrite(reader); // rewrite first

        if (c.isScoring()) {
          if (this.getBoost() !== 1.0) {
            // incorporate boost
            if (query === c.getQuery()) {
              // if rewrite was no-op
              query = query.clone(); // then clone before boost
            }
            // Since the BooleanQuery only has 1 clause, the BooleanQuery will be written out. Therefore the rewritten Query's
            // boost must incorporate both the clause's boost, and the boost of the BooleanQuery itself
            query.setBoost(Math.fround(this.getBoost() * query.getBoost()));
          }
        } else {
          // our single clause is a filter
          if (query.getBoost() !== 0) {
            query = query.clone();
            query.setBoost(0);
          }
        }

        return query;
      }
    }

    let clone: BooleanQuery | null = null; // recursively rewrite
    for (let i = 0; i < this.clauses_.length; i++) {
      const c = this.clauses_[i]!;
      const query = c.getQuery().rewrite(reader);
      if (query !== c.getQuery()) {
        // clause rewrote: must clone
        if (clone === null) {
          // The BooleanQuery clone is lazily initialized so only initialize it if a rewritten clause differs from the original clause (and hasn't been already initialized)
          clone = this.clone();
        }
        clone.clauses_[i] = new BooleanClause(query, c.getOccur());
      }
    }
    if (clone !== null) {
      return clone; // some clauses rewrote
    } else {
      return this; // no clauses rewrote
    }
  }

  override clone(): BooleanQuery {
    const clone = super.clone() as BooleanQuery;
    clone.clauses_ = [...this.clauses_];
    return clone;
  }

  /** Prints a user-readable version of this query. */
  toStringField(field: string): string {
    let buffer = "";
    const needParens = this.getBoost() !== 1.0 || this.getMinimumNumberShouldMatch() > 0;
    if (needParens) {
      buffer += "(";
    }

    for (let i = 0; i < this.clauses_.length; i++) {
      const c = this.clauses_[i]!;
      buffer += occurToString(c.getOccur());

      const subQuery = c.getQuery();
      if (subQuery !== null && subQuery !== undefined) {
        if (subQuery instanceof BooleanQuery) {
          // wrap sub-bools in parens
          buffer += "(";
          buffer += subQuery.toString(field);
          buffer += ")";
        } else {
          buffer += subQuery.toString(field);
        }
      } else {
        buffer += "null";
      }

      if (i !== this.clauses_.length - 1) {
        buffer += " ";
      }
    }

    if (needParens) {
      buffer += ")";
    }

    if (this.getMinimumNumberShouldMatch() > 0) {
      buffer += "~";
      buffer += this.getMinimumNumberShouldMatch();
    }

    if (this.getBoost() !== 1.0) {
      buffer += ToStringUtils.boost(this.getBoost());
    }

    return buffer;
  }

  /** Returns true iff <code>o</code> is equal to this. */
  override equals(o: unknown): boolean {
    if (!(o instanceof BooleanQuery)) {
      return false;
    }
    return (
      super.equals(o) &&
      this.clauses_.length === o.clauses_.length &&
      this.clauses_.every((c, i) => c.equals(o.clauses_[i])) &&
      this.getMinimumNumberShouldMatch() === o.getMinimumNumberShouldMatch() &&
      this.disableCoord === o.disableCoord
    );
  }

  /** Returns a hash code value for this object. */
  override hashCode(): number {
    // Java: super.hashCode() ^ clauses.hashCode() + getMinimumNumberShouldMatch() + (disableCoord ? 17:0)  ('+' binds tighter than '^')
    let h = 1;
    for (const c of this.clauses_) h = (Math.imul(31, h) + c.hashCode()) | 0;
    return super.hashCode() ^ ((h + this.getMinimumNumberShouldMatch() + (this.disableCoord ? 17 : 0)) | 0);
  }
}

