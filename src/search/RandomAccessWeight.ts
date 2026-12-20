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

// Port of org.apache.lucene.search.RandomAccessWeight (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { Bits } from "../util/Bits.js";
import { ConstantScoreScorer } from "./ConstantScoreScorer.js";
import { ConstantScoreWeight } from "./ConstantScoreWeight.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import type { Query } from "./Query.js";
import type { Scorer } from "./Scorer.js";
import { TwoPhaseIterator } from "./TwoPhaseIterator.js";

/** Base class to build {@link Weight}s that are based on random-access bits such as live docs or doc values. */
export abstract class RandomAccessWeight extends ConstantScoreWeight {
  /** Sole constructor. */
  protected constructor(query: Query) {
    super(query);
  }

  /** Return a {@link Bits} instance representing documents that match this weight. */
  protected abstract getMatchingDocs(context: LeafReaderContext): Bits | null;

  scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
    const matchingDocs = this.getMatchingDocs(context);
    if (matchingDocs === null || matchingDocs instanceof Bits.MatchNoBits) {
      return null;
    }
    const approximation = DocIdSetIterator.all(context.reader().maxDoc());
    const twoPhase = new (class extends TwoPhaseIterator {
      constructor() {
        super(approximation);
      }

      matches(): boolean {
        const doc = approximation.docID();
        if (acceptDocs !== null && acceptDocs.get(doc) === false) {
          return false;
        }
        return matchingDocs.get(doc);
      }
    })();

    return new ConstantScoreScorer(this, this.score(), twoPhase);
  }
}
