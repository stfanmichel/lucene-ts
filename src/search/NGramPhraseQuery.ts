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

// Port of org.apache.lucene.search.NGramPhraseQuery (Lucene 5.2.1).
// Deviation: Java hashCode() XORs the identity hash codes of the (freshly cloned) terms/positions arrays, which is not reproducible;
// a content-based hash is used instead (equals is unaffected).

import type { IndexReader } from "../index/IndexReader.js";
import { Float } from "../util/JavaNumbers.js";
import { PhraseQuery } from "./PhraseQuery.js";
import type { Query } from "./Query.js";

/** This is a {@link PhraseQuery} which is optimized for n-gram phrase query. For example, when you query "ABCD" on a 2-gram field, you may want to use NGramPhraseQuery rather than {@link PhraseQuery}, because NGramPhraseQuery will {@link #rewrite(IndexReader)} the query to "AB/0 CD/2", while {@link PhraseQuery} will query "AB/0 BC/1 CD/2" (where term/position). */
export class NGramPhraseQuery extends PhraseQuery {
  private readonly n: number;

  /** Constructor that takes gram size. */
  constructor(n: number) {
    super();
    this.n = n;
  }

  override rewrite(reader: IndexReader): Query {
    if (this.getSlop() !== 0) return super.rewrite(reader);

    // check whether optimizable or not
    if (
      this.n < 2 || // non-overlap n-gram cannot be optimized
      this.getTerms().length < 3 // too short to optimize
    )
      return super.rewrite(reader);

    // check all posIncrement is 1
    // Note: If you make a query like new PhraseQuery("a", "b") then a and b will have
    // position 0 and 1 resp...
    const positions = this.getPositions();
    const terms = this.getTerms();
    let prevPosition = positions[0]!;
    for (let i = 1; i < positions.length; i++) {
      const pos = positions[i]!;
      if (prevPosition + 1 !== pos) return super.rewrite(reader);
      prevPosition = pos;
    }

    // now create the new optimized phrase query for n-gram
    const optimized = new PhraseQuery();
    optimized.setBoost(this.getBoost());
    let pos = 0;
    const lastPos = terms.length - 1;
    for (let i = 0; i < terms.length; i++) {
      if (pos % this.n === 0 || pos >= lastPos) {
        optimized.add(terms[i]!, positions[i]!);
      }
      pos++;
    }

    return optimized;
  }

  /** Return true iff <code>o</code> is equal to this. */
  override equals(o: unknown): boolean {
    if (!(o instanceof NGramPhraseQuery)) return false;
    const other = o;
    if (this.n !== other.n) return false;
    return super.equals(other);
  }

  /** Return a hash code for this object. */
  override hashCode(): number {
    let h = Float.floatToIntBits(this.getBoost()) ^ this.getSlop() ^ this.n;
    for (const t of this.getTerms()) h ^= t.hashCode();
    for (const p of this.getPositions()) h ^= p;
    return h | 0;
  }
}
