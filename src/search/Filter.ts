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

// Port of org.apache.lucene.search.Filter (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Term } from "../index/Term.js";
import { lassert } from "../util/assertions.js";
import type { Bits } from "../util/Bits.js";
import { ConstantScoreScorer } from "./ConstantScoreScorer.js";
import type { DocIdSet } from "./DocIdSet.js";
import { Explanation } from "./Explanation.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import type { Scorer } from "./Scorer.js";
import { Weight } from "./Weight.js";

/** Convenient base class for building queries that only perform matching, but no scoring. The scorer produced by such queries always returns 0 as score. */
export abstract class Filter extends Query {
  /** Creates a {@link DocIdSet} enumerating the documents that should be permitted in search results. */
  abstract getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null;

  override createWeight(_searcher: IndexSearcher, _needsScores: boolean): Weight {
    const self = this;
    return new (class extends Weight {
      constructor() {
        super(self);
      }

      extractTerms(_terms: Set<Term>): void {}

      getValueForNormalization(): number {
        return 0;
      }

      normalize(_norm: number, _topLevelBoost: number): void {}

      explain(context: LeafReaderContext, doc: number): Explanation {
        const scorer = this.scorer(context, context.reader().getLiveDocs());
        const match = scorer !== null && scorer.advance(doc) === doc;
        if (match) {
          lassert(
            () => scorer!.score() === 0,
            () => "filter score must be 0",
          );
          return Explanation.match(0, "Match on id " + doc);
        } else {
          return Explanation.match(0, "No match on id " + doc);
        }
      }

      scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
        const set = self.getDocIdSet(context, acceptDocs);
        if (set === null) {
          // null is allowed to be returned by iterator(), in this case we disable the scorer
          return null;
        }
        const iterator = set.iterator();
        if (iterator === null) {
          return null;
        }
        return new ConstantScoreScorer(this, 0, iterator);
      }
    })();
  }
}
