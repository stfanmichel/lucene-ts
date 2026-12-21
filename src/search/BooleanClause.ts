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

// Port of org.apache.lucene.search.BooleanClause (Lucene 5.2.1).
// Deviation: Occur is a numeric TS enum (its toString is the Occur.toString() function below); Java's enum hashCode is an identity
// hash, the ordinal is used here.

import { NullPointerException } from "../errors.js";
import type { Query } from "./Query.js";

/** Specifies how clauses are to occur in matching documents. */
export enum Occur {
  /** Use this operator for clauses that <i>must</i> appear in the matching documents. */
  MUST,
  /** Like {@link #MUST} except that these clauses do not participate in scoring. */
  FILTER,
  /** Use this operator for clauses that <i>should</i> appear in the matching documents. */
  SHOULD,
  /** Use this operator for clauses that <i>must not</i> appear in the matching documents. */
  MUST_NOT,
}

/** Java Occur.toString() */
export function occurToString(occur: Occur): string {
  switch (occur) {
    case Occur.MUST:
      return "+";
    case Occur.FILTER:
      return "#";
    case Occur.SHOULD:
      return "";
    case Occur.MUST_NOT:
      return "-";
  }
}

/** A clause in a BooleanQuery. */
export class BooleanClause {
  /** The query whose matching documents are combined by the boolean query. */
  private query: Query;

  private occur: Occur;

  /** Constructs a BooleanClause. */
  constructor(query: Query, occur: Occur) {
    if (query === null || query === undefined) throw new NullPointerException("Query must not be null");
    if (occur === null || occur === undefined) throw new NullPointerException("Occur must not be null");
    this.query = query;
    this.occur = occur;
  }

  getOccur(): Occur {
    return this.occur;
  }

  setOccur(occur: Occur): void {
    if (occur === null || occur === undefined) throw new NullPointerException("Occur must not be null");
    this.occur = occur;
  }

  getQuery(): Query {
    return this.query;
  }

  setQuery(query: Query): void {
    if (query === null || query === undefined) throw new NullPointerException("Query must not be null");
    this.query = query;
  }

  isProhibited(): boolean {
    return Occur.MUST_NOT === this.occur;
  }

  isRequired(): boolean {
    return this.occur === Occur.MUST || this.occur === Occur.FILTER;
  }

  isScoring(): boolean {
    return this.occur === Occur.MUST || this.occur === Occur.SHOULD;
  }

  /** Returns true if <code>o</code> is equal to this. */
  equals(o: unknown): boolean {
    if (o === null || o === undefined || !(o instanceof BooleanClause)) return false;
    return this.query.equals(o.query) && this.occur === o.occur;
  }

  /** Returns a hash code value for this object. */
  hashCode(): number {
    return (Math.imul(31, this.query.hashCode()) + this.occur) | 0;
  }

  toString(): string {
    return occurToString(this.occur) + this.query.toString();
  }
}
