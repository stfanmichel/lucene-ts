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

// Port of org.apache.lucene.search.ReqOptSumScorer (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { lassert } from "../util/assertions.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import { ChildScorer, Scorer } from "./Scorer.js";
import type { TwoPhaseIterator } from "./TwoPhaseIterator.js";

/** A Scorer for queries with a required part and an optional part. Delays skipTo() on the optional part until a score() is needed. */
export class ReqOptSumScorer extends Scorer {
  /** The scorers passed from the constructor. These are set to null as soon as their next() or skipTo() returns false. */
  protected readonly reqScorer: Scorer;
  protected optScorer: Scorer | null;

  /** Construct a <code>ReqOptScorer</code>. */
  constructor(reqScorer: Scorer, optScorer: Scorer) {
    super(reqScorer.getWeight());
    lassert(() => reqScorer !== null);
    lassert(() => optScorer !== null);
    this.reqScorer = reqScorer;
    this.optScorer = optScorer;
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    return this.reqScorer.asTwoPhaseIterator();
  }

  nextDoc(): number {
    return this.reqScorer.nextDoc();
  }

  advance(target: number): number {
    return this.reqScorer.advance(target);
  }

  docID(): number {
    return this.reqScorer.docID();
  }

  /** Returns the score of the current document matching the query. Initially invalid, until {@link #nextDoc()} is called the first time. */
  score(): number {
    // TODO: sum into a double and cast to float if we ever send required clauses to BS1
    const curDoc = this.reqScorer.docID();
    const reqScore = this.reqScorer.score();
    if (this.optScorer === null) {
      return reqScore;
    }

    let optScorerDoc = this.optScorer.docID();
    if (optScorerDoc < curDoc && (optScorerDoc = this.optScorer.advance(curDoc)) === DocIdSetIterator.NO_MORE_DOCS) {
      this.optScorer = null;
      return reqScore;
    }

    return optScorerDoc === curDoc ? Math.fround(reqScore + this.optScorer.score()) : reqScore;
  }

  freq(): number {
    // we might have deferred advance()
    this.score();
    return this.optScorer !== null && this.optScorer.docID() === this.reqScorer.docID() ? 2 : 1;
  }

  override getChildren(): readonly ChildScorer[] {
    const children: ChildScorer[] = [];
    children.push(new ChildScorer(this.reqScorer, "MUST"));
    children.push(new ChildScorer(this.optScorer!, "SHOULD"));
    return children;
  }

  cost(): number {
    return this.reqScorer.cost();
  }
}
