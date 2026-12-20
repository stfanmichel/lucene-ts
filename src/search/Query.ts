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

// Port of org.apache.lucene.search.Query (Lucene 5.2.1).
// Deviations: Java's Object.clone() (shallow copy) is a shallow copy of the own fields on a prototype-preserving object;
// getClass().hashCode() (identity hash in Java) is the Java hash of the class name.

import { UnsupportedOperationException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import { Float, javaStringHashCode } from "../util/JavaNumbers.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import type { Weight } from "./Weight.js";

/**
 * The abstract base class for queries.
 * <p>Instantiable subclasses are: TermQuery, BooleanQuery, MatchAllDocsQuery, ...
 */
export abstract class Query {
  private boost = 1.0; // query boost factor (float)

  /** Sets the boost for this query clause to <code>b</code>. Documents matching this clause will (in addition to the normal weightings) have their score multiplied by <code>b</code>. */
  setBoost(b: number): void {
    this.boost = Math.fround(b);
  }

  /** Gets the boost for this clause. Documents matching this clause will (in addition to the normal weightings) have their score multiplied by <code>b</code>. The boost is 1.0 by default. */
  getBoost(): number {
    return this.boost;
  }

  /** Prints a query to a string, with <code>field</code> assumed to be the default field and omitted. */
  abstract toStringField(field: string): string;

  /** Prints a query to a string. */
  toString(field?: string): string {
    return this.toStringField(field ?? "");
  }

  /**
   * Expert: Constructs an appropriate Weight implementation for this query.
   * <p>Only implemented by primitive queries, which re-write to themselves.
   * @param needsScores True if document scores ({@link Scorer#score}) or match frequencies ({@link Scorer#freq}) are needed.
   */
  createWeight(_searcher: IndexSearcher, _needsScores: boolean): Weight {
    throw new UnsupportedOperationException("Query " + this + " does not implement createWeight");
  }

  /** Expert: called to re-write queries into primitive queries. For example, a PrefixQuery will be rewritten into a BooleanQuery that consists of TermQuerys. */
  rewrite(_reader: IndexReader): Query {
    return this;
  }

  /** Returns a clone of this query. */
  clone(): Query {
    return Object.assign(Object.create(Object.getPrototypeOf(this)) as Query, this);
  }

  hashCode(): number {
    return Float.floatToIntBits(this.getBoost()) ^ javaStringHashCode(this.constructor.name);
  }

  equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    const other = obj as Query;
    if (Float.floatToIntBits(this.boost) !== Float.floatToIntBits(other.boost)) return false;
    return true;
  }
}
