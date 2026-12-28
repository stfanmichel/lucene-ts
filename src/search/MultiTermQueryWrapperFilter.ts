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

// Port of org.apache.lucene.search.MultiTermQueryWrapperFilter (Lucene 5.2.1).
// Deviations: `query.field` is read through getField(); the single-argument getTermsEnum(terms) is getTermsEnumDefault(terms).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { PostingsEnum } from "../index/PostingsEnum.js";
import { PostingsEnum as PE } from "../index/PostingsEnum.js";
import { lassert } from "../util/assertions.js";
import { BitDocIdSetBuilder } from "../util/BitDocIdSet.js";
import type { Bits } from "../util/Bits.js";
import type { DocIdSet } from "./DocIdSet.js";
import { Filter } from "./Filter.js";
import type { MultiTermQuery } from "./MultiTermQuery.js";

/** A wrapper for {@link MultiTermQuery}, that exposes its functionality as a {@link Filter}. */
export class MultiTermQueryWrapperFilter<Q extends MultiTermQuery> extends Filter {
  protected readonly query: Q;

  /** Wrap a {@link MultiTermQuery} as a Filter. */
  protected constructor(query: Q) {
    super();
    this.query = query;
  }

  toStringField(field: string): string {
    // query.toString should be ok for the filter, too, if the query boost is 1.0f
    return this.query.toString(field);
  }

  override equals(o: unknown): boolean {
    if (o === this) return true;
    if (super.equals(o) === false) {
      return false;
    }
    return this.query.equals((o as MultiTermQueryWrapperFilter<MultiTermQuery>).query);
  }

  override hashCode(): number {
    return (Math.imul(31, super.hashCode()) + this.query.hashCode()) | 0;
  }

  /** Returns the field name for this query */
  getField(): string {
    return this.query.getField();
  }

  /** Returns a DocIdSet with documents that should be permitted in search results. */
  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    const terms = context.reader().terms(this.query.getField());
    if (terms === null) {
      // field does not exist
      return null;
    }

    const termsEnum = this.query.getTermsEnumDefault(terms);
    lassert(() => termsEnum !== null);

    const builder = new BitDocIdSetBuilder(context.reader().maxDoc());
    let docs: PostingsEnum | null = null;
    while (termsEnum.next() !== null) {
      docs = termsEnum.postings(acceptDocs, docs, PE.NONE);
      builder.or(docs!);
    }

    return builder.build();
  }
}
