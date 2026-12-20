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

// Port of org.apache.lucene.search.ConstantScoreWeight (Lucene 5.2.1). Java floats are rounded with Math.fround.

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Term } from "../index/Term.js";
import { Explanation } from "./Explanation.js";
import type { Query } from "./Query.js";
import { Weight } from "./Weight.js";

/**
 * A Weight that has a constant score equal to the boost of the wrapped query. This is typically useful when building
 * queries which do not produce meaningful scores and are mostly useful for filtering.
 * @lucene.internal
 */
export abstract class ConstantScoreWeight extends Weight {
  private queryNorm: number;
  private queryWeight: number;

  protected constructor(query: Query) {
    super(query);
    this.queryWeight = this.getQuery().getBoost();
    this.queryNorm = 1.0;
  }

  extractTerms(_terms: Set<Term>): void {
    // most constant-score queries don't wrap index terms
    // eg. geo filters, doc values queries, ...
    // override if your constant-score query does wrap terms
  }

  getValueForNormalization(): number {
    return Math.fround(this.queryWeight * this.queryWeight);
  }

  normalize(norm: number, topLevelBoost: number): void {
    this.queryNorm = Math.fround(norm * topLevelBoost);
    this.queryWeight = Math.fround(this.queryWeight * this.queryNorm);
  }

  /** Return the score produced by this {@link Weight}. */
  protected score(): number {
    return this.queryWeight;
  }

  explain(context: LeafReaderContext, doc: number): Explanation {
    const s = this.scorer(context, context.reader().getLiveDocs());
    let exists: boolean;
    if (s === null) {
      exists = false;
    } else {
      const twoPhase = s.asTwoPhaseIterator();
      if (twoPhase === null) {
        exists = s.advance(doc) === doc;
      } else {
        exists = twoPhase.approximation().advance(doc) === doc && twoPhase.matches();
      }
    }

    if (exists) {
      return Explanation.match(this.queryWeight, this.getQuery().toString() + ", product of:", Explanation.match(this.getQuery().getBoost(), "boost"), Explanation.match(this.queryNorm, "queryNorm"));
    } else {
      return Explanation.noMatch(this.getQuery().toString() + " doesn't match id " + doc);
    }
  }
}

