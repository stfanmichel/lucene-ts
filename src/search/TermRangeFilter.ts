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

// Port of org.apache.lucene.search.TermRangeFilter (Lucene 5.2.1).

import { BytesRef } from "../util/BytesRef.js";
import { MultiTermQueryWrapperFilter } from "./MultiTermQueryWrapperFilter.js";
import { TermRangeQuery } from "./TermRangeQuery.js";

/** A Filter that restricts search results to a range of term values in a given field. */
export class TermRangeFilter extends MultiTermQueryWrapperFilter<TermRangeQuery> {
  /** @param lowerTerm The lower bound on this range @param upperTerm The upper bound on this range */
  constructor(fieldName: string, lowerTerm: BytesRef | null, upperTerm: BytesRef | null, includeLower: boolean, includeUpper: boolean) {
    super(new TermRangeQuery(fieldName, lowerTerm, upperTerm, includeLower, includeUpper));
  }

  /** Factory that creates a new TermRangeFilter using Strings for term text. */
  static newStringRange(field: string, lowerTerm: string | null, upperTerm: string | null, includeLower: boolean, includeUpper: boolean): TermRangeFilter {
    const lower = lowerTerm === null ? null : new BytesRef(lowerTerm);
    const upper = upperTerm === null ? null : new BytesRef(upperTerm);
    return new TermRangeFilter(field, lower, upper, includeLower, includeUpper);
  }

  /** Constructs a filter for field <code>fieldName</code> matching less than or equal to <code>upperTerm</code>. */
  static Less(fieldName: string, upperTerm: BytesRef): TermRangeFilter {
    return new TermRangeFilter(fieldName, null, upperTerm, false, true);
  }

  /** Constructs a filter for field <code>fieldName</code> matching greater than or equal to <code>lowerTerm</code>. */
  static More(fieldName: string, lowerTerm: BytesRef): TermRangeFilter {
    return new TermRangeFilter(fieldName, lowerTerm, null, true, false);
  }

  /** Returns the lower value of this range filter */
  getLowerTerm(): BytesRef | null {
    return this.query.getLowerTerm();
  }

  /** Returns the upper value of this range filter */
  getUpperTerm(): BytesRef | null {
    return this.query.getUpperTerm();
  }

  /** Returns <code>true</code> if the lower endpoint is inclusive */
  includesLower(): boolean {
    return this.query.includesLower();
  }

  /** Returns <code>true</code> if the upper endpoint is inclusive */
  includesUpper(): boolean {
    return this.query.includesUpper();
  }
}
