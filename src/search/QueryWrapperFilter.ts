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

// Port of org.apache.lucene.search.QueryWrapperFilter (Lucene 5.2.1).

import { NullPointerException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Bits } from "../util/Bits.js";
import { ConstantScoreQuery } from "./ConstantScoreQuery.js";
import { DocIdSet } from "./DocIdSet.js";
import type { DocIdSetIterator } from "./DocIdSetIterator.js";
import { Filter } from "./Filter.js";
import { IndexSearcher } from "./IndexSearcher.js";
import type { Query } from "./Query.js";

/** Constrains search results to only match those which also match a provided query. */
export class QueryWrapperFilter extends Filter {
  private readonly query: Query;

  /** Constructs a filter which only matches documents matching <code>query</code>. */
  constructor(query: Query) {
    super();
    if (query === null || query === undefined) throw new NullPointerException("Query may not be null");
    this.query = query;
  }

  override rewrite(_reader: IndexReader): Query {
    const rewritten = new ConstantScoreQuery(this.query);
    rewritten.setBoost(0);
    return rewritten;
  }

  /** returns the inner Query */
  getQuery(): Query {
    return this.query;
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    // get a private context that is used to rewrite, createWeight and score eventually
    const privateContext = context.reader().getContext();
    const weight = new IndexSearcher(privateContext).createNormalizedWeight(this.query, false);
    return new (class extends DocIdSet {
      iterator(): DocIdSetIterator | null {
        return weight.scorer(privateContext, acceptDocs);
      }

      ramBytesUsed(): number {
        return 0;
      }
    })();
  }

  toStringField(field: string): string {
    return "QueryWrapperFilter(" + this.query.toString(field) + ")";
  }

  override equals(o: unknown): boolean {
    if (super.equals(o) === false) {
      return false;
    }
    return this.query.equals((o as QueryWrapperFilter).query);
  }

  override hashCode(): number {
    return (Math.imul(31, super.hashCode()) + this.query.hashCode()) | 0;
  }
}
