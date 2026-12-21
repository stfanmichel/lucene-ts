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

// Port of org.apache.lucene.search.ReqExclScorer (Lucene 5.2.1).

import { lassert } from "../util/assertions.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import { ChildScorer, Scorer } from "./Scorer.js";
import { TwoPhaseIterator } from "./TwoPhaseIterator.js";

/** A Scorer for queries with a required subscorer and an excluding (prohibited) sub {@link Scorer}. */
export class ReqExclScorer extends Scorer {
  private readonly reqScorer: Scorer;
  // approximations of the scorers, or the scorers themselves if they don't support approximations
  private readonly reqApproximation: DocIdSetIterator;
  private readonly exclApproximation: DocIdSetIterator;
  // two-phase views of the scorers, or null if they do not support approximations
  private readonly reqTwoPhaseIterator: TwoPhaseIterator | null;
  private readonly exclTwoPhaseIterator: TwoPhaseIterator | null;

  /** Construct a <code>ReqExclScorer</code>. */
  constructor(reqScorer: Scorer, exclScorer: Scorer) {
    super(reqScorer.getWeight());
    this.reqScorer = reqScorer;
    this.reqTwoPhaseIterator = reqScorer.asTwoPhaseIterator();
    if (this.reqTwoPhaseIterator === null) {
      this.reqApproximation = reqScorer;
    } else {
      this.reqApproximation = this.reqTwoPhaseIterator.approximation();
    }
    this.exclTwoPhaseIterator = exclScorer.asTwoPhaseIterator();
    if (this.exclTwoPhaseIterator === null) {
      this.exclApproximation = exclScorer;
    } else {
      this.exclApproximation = this.exclTwoPhaseIterator.approximation();
    }
  }

  nextDoc(): number {
    return this.toNonExcluded(this.reqApproximation.nextDoc());
  }

  /** Confirms whether or not the given {@link TwoPhaseIterator} matches on the current document. */
  private static matchesIt(it: TwoPhaseIterator | null): boolean {
    return it === null || it.matches();
  }

  /** Confirm whether there is a match given the current positions of the req and excl approximations. */
  private static matches(doc: number, exclDoc: number, reqTwoPhaseIterator: TwoPhaseIterator | null, exclTwoPhaseIterator: TwoPhaseIterator | null): boolean {
    lassert(() => exclDoc >= doc);
    if (doc === exclDoc && ReqExclScorer.matchesIt(exclTwoPhaseIterator)) {
      return false;
    }
    return ReqExclScorer.matchesIt(reqTwoPhaseIterator);
  }

  /** Advance to the next non-excluded doc. */
  private toNonExcluded(doc: number): number {
    let exclDoc = this.exclApproximation.docID();
    for (; ; doc = this.reqApproximation.nextDoc()) {
      if (doc === DocIdSetIterator.NO_MORE_DOCS) {
        return DocIdSetIterator.NO_MORE_DOCS;
      }
      if (exclDoc < doc) {
        exclDoc = this.exclApproximation.advance(doc);
      }
      if (ReqExclScorer.matches(doc, exclDoc, this.reqTwoPhaseIterator, this.exclTwoPhaseIterator)) {
        return doc;
      }
    }
  }

  docID(): number {
    return this.reqScorer.docID();
  }

  freq(): number {
    return this.reqScorer.freq();
  }

  cost(): number {
    return this.reqScorer.cost();
  }

  score(): number {
    return this.reqScorer.score(); // reqScorer may be null when next() or skipTo() already return false
  }

  override getChildren(): readonly ChildScorer[] {
    return [new ChildScorer(this.reqScorer, "MUST")];
  }

  advance(target: number): number {
    return this.toNonExcluded(this.reqApproximation.advance(target));
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    if (this.reqTwoPhaseIterator === null) {
      return null;
    }
    const self = this;
    return new (class extends TwoPhaseIterator {
      constructor() {
        super(self.reqApproximation);
      }

      matches(): boolean {
        const doc = self.reqApproximation.docID();
        // if doc < exclApproximation.docID() then we need to advance the excl scorer to the doc
        let exclDoc = self.exclApproximation.docID();
        if (exclDoc < doc) {
          exclDoc = self.exclApproximation.advance(doc);
        }
        return ReqExclScorer.matches(doc, exclDoc, self.reqTwoPhaseIterator, self.exclTwoPhaseIterator);
      }
    })();
  }
}
