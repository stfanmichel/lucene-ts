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

// Port of org.apache.lucene.search.DisjunctionScorer (Lucene 5.2.1).

import { IllegalArgumentException } from "../errors.js";
import { DisiPriorityQueue } from "./DisiPriorityQueue.js";
import { DisiWrapper } from "./DisiWrapper.js";
import { DisjunctionDISIApproximation } from "./DisjunctionDISIApproximation.js";
import { ChildScorer, Scorer } from "./Scorer.js";
import { TwoPhaseIterator } from "./TwoPhaseIterator.js";
import type { Weight } from "./Weight.js";

/** Base class for Scorers that score disjunctions. */
export abstract class DisjunctionScorer extends Scorer {
  private readonly needsScores: boolean;

  private readonly subScorers: DisiPriorityQueue<Scorer>;
  private readonly cost_: number;

  /** Linked list of scorers which are on the current doc */
  private topScorers: DisiWrapper<Scorer> | null = null;

  protected constructor(weight: Weight, subScorers: readonly Scorer[], needsScores: boolean) {
    super(weight);
    if (subScorers.length <= 1) {
      throw new IllegalArgumentException("There must be at least 2 subScorers");
    }
    this.subScorers = new DisiPriorityQueue<Scorer>(subScorers.length);
    let cost = 0;
    for (const scorer of subScorers) {
      const w = new DisiWrapper<Scorer>(scorer);
      cost += w.cost;
      this.subScorers.add(w);
    }
    this.cost_ = cost;
    this.needsScores = needsScores;
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    let hasApproximation = false;
    for (const w of this.subScorers) {
      if (w.twoPhaseView !== null) {
        hasApproximation = true;
        break;
      }
    }

    if (!hasApproximation) {
      // none of the sub scorers supports approximations
      return null;
    }

    // note it is important to share the same pq as this scorer so that rebalancing the pq through the approximation will also rebalance the pq in this scorer.
    const self = this;
    return new (class extends TwoPhaseIterator {
      constructor() {
        super(new DisjunctionDISIApproximation<Scorer>(self.subScorers));
      }

      matches(): boolean {
        let topScorers = self.subScorers.topList();
        // remove the head of the list as long as it does not match
        while (topScorers.twoPhaseView !== null && !topScorers.twoPhaseView.matches()) {
          topScorers = topScorers.next!;
          if (topScorers === null) {
            return false;
          }
        }

        // now we know we have at least one match since the first element of 'topScorers' matched
        if (self.needsScores) {
          // if scores or freqs are needed, we also need to remove scorers from the list that do not match
          let previous: DisiWrapper<Scorer> = topScorers;
          for (let w = topScorers.next; w !== null; w = w.next) {
            if (w.twoPhaseView !== null && !w.twoPhaseView.matches()) {
              // 'previous' still matches, move the cursor forward
              previous.next = w.next;
            } else {
              previous = w;
            }
          }
        } else {
          // lazy-loading of freq and score: we assume that the first element of 'topScorers' is the only matching sub scorer, which is safe because nothing will use the score/freq
          topScorers.next = null;
        }

        self.topScorers = topScorers;
        return true;
      }
    })();
  }

  cost(): number {
    return this.cost_;
  }

  docID(): number {
    return this.subScorers.top().doc;
  }

  nextDoc(): number {
    this.topScorers = null;
    let top = this.subScorers.top();
    const doc = top.doc;
    do {
      top.doc = top.iterator.nextDoc();
      top = this.subScorers.updateTop();
    } while (top.doc === doc);

    return top.doc;
  }

  advance(target: number): number {
    this.topScorers = null;
    let top = this.subScorers.top();
    do {
      top.doc = top.iterator.advance(target);
      top = this.subScorers.updateTop();
    } while (top.doc < target);

    return top.doc;
  }

  freq(): number {
    if (this.topScorers === null) {
      this.topScorers = this.subScorers.topList();
    }
    let freq = 1;
    for (let w = this.topScorers.next; w !== null; w = w.next) {
      freq += 1;
    }
    return freq;
  }

  score(): number {
    if (this.topScorers === null) {
      this.topScorers = this.subScorers.topList();
    }
    return this.scoreList(this.topScorers);
  }

  /** Compute the score for the given linked list of scorers. (named score(DisiWrapper) in Java) */
  protected abstract scoreList(topList: DisiWrapper<Scorer>): number;

  override getChildren(): readonly ChildScorer[] {
    const children: ChildScorer[] = [];
    for (const scorer of this.subScorers) {
      children.push(new ChildScorer(scorer.iterator, "SHOULD"));
    }
    return children;
  }
}
