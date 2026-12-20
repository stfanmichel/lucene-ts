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

// Port of org.apache.lucene.search.ConstantScoreScorer (Lucene 5.2.1).

import type { DocIdSetIterator } from "./DocIdSetIterator.js";
import { Scorer } from "./Scorer.js";
import { TwoPhaseIterator } from "./TwoPhaseIterator.js";
import type { Weight } from "./Weight.js";

/** A constant-scoring {@link Scorer}. */
export class ConstantScoreScorer extends Scorer {
  private readonly score_: number;
  private readonly twoPhaseIterator: TwoPhaseIterator | null;
  private readonly disi: DocIdSetIterator;

  /** Constructor based on a {@link DocIdSetIterator} which will be used to drive iteration. Two phase iteration will not be supported. */
  constructor(weight: Weight, score: number, disi: DocIdSetIterator);
  /** Constructor based on a {@link TwoPhaseIterator}. In that case the {@link Scorer} will support two-phase iteration. */
  constructor(weight: Weight, score: number, twoPhaseIterator: TwoPhaseIterator);
  constructor(weight: Weight, score: number, it: DocIdSetIterator | TwoPhaseIterator) {
    super(weight);
    this.score_ = Math.fround(score);
    if (it instanceof TwoPhaseIterator) {
      this.twoPhaseIterator = it;
      this.disi = TwoPhaseIterator.asDocIdSetIterator(it);
    } else {
      this.twoPhaseIterator = null;
      this.disi = it;
    }
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    return this.twoPhaseIterator;
  }

  score(): number {
    return this.score_;
  }

  freq(): number {
    return 1;
  }

  docID(): number {
    return this.disi.docID();
  }

  nextDoc(): number {
    return this.disi.nextDoc();
  }

  advance(target: number): number {
    return this.disi.advance(target);
  }

  cost(): number {
    return this.disi.cost();
  }
}
