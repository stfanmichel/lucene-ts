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

// Port of org.apache.lucene.search.BooleanTopLevelScorers (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { ConjunctionScorer } from "./ConjunctionScorer.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import { FilterScorer } from "./FilterScorer.js";
import { ReqOptSumScorer } from "./ReqOptSumScorer.js";
import { ChildScorer, Scorer } from "./Scorer.js";
import type { Weight } from "./Weight.js";

/** Used by BooleanWeight to allow a more efficient top-level BooleanScorer. */
/** Scorer that multiplies a sub-scorer's score by a constant factor (the coord). */
export class BoostedScorer extends FilterScorer {
  private readonly boost: number;

  constructor(in_: Scorer, boost: number) {
    super(in_);
    this.boost = Math.fround(boost);
  }

  override score(): number {
    return Math.fround(this.in_.score() * this.boost);
  }

  override getChildren(): readonly ChildScorer[] {
    return [new ChildScorer(this.in_, "BOOSTED")];
  }
}

/** Scorer used for conjunctions with an optional clause (minShouldMatch > 0) that applies coord from the freq of the optional clause. */
export class CoordinatingConjunctionScorer extends ConjunctionScorer {
  private readonly coords: ArrayLike<number>;
  private readonly reqCount: number;
  private readonly req: Scorer;
  private readonly opt: Scorer;

  constructor(weight: Weight, coords: ArrayLike<number>, req: Scorer, reqCount: number, opt: Scorer) {
    super(weight, [req, opt], [req, opt]);
    this.coords = coords;
    this.req = req;
    this.reqCount = reqCount;
    this.opt = opt;
  }

  override score(): number {
    return Math.fround(Math.fround(this.req.score() + this.opt.score()) * this.coords[this.reqCount + this.opt.freq()]!);
  }
}

/** Scorer used for req-opt with a single optional clause. */
export class ReqSingleOptScorer extends ReqOptSumScorer {
  // coord factor if just the required part matches
  private readonly coordReq: number;
  // coord factor if both required and optional part matches
  private readonly coordBoth: number;

  /**
   * Construct a <code>ReqOptScorer</code>.
   * @param reqScorer The required scorer. This must match.
   * @param optScorer The optional scorer. This is used for scoring only.
   * @param coordReq The coord factor if only the required part matches
   * @param coordBoth The coord factor if both required and optional part matches
   */
  constructor(reqScorer: Scorer, optScorer: Scorer, coordReq: number, coordBoth: number) {
    super(reqScorer, optScorer);
    this.coordReq = Math.fround(coordReq);
    this.coordBoth = Math.fround(coordBoth);
  }

  override score(): number {
    // TODO: sum into a double and cast to float if we ever send required clauses to BS1
    const curDoc = this.reqScorer.docID();
    const reqScore = this.reqScorer.score();
    if (this.optScorer === null) {
      return Math.fround(reqScore * this.coordReq);
    }

    let optScorerDoc = this.optScorer.docID();
    if (optScorerDoc < curDoc && (optScorerDoc = this.optScorer.advance(curDoc)) === DocIdSetIterator.NO_MORE_DOCS) {
      this.optScorer = null;
      return Math.fround(reqScore * this.coordReq);
    }

    return optScorerDoc === curDoc ? Math.fround(Math.fround(reqScore + this.optScorer.score()) * this.coordBoth) : Math.fround(reqScore * this.coordReq);
  }
}

/** Scorer used for req-opt with multiple optional clauses (the coord factor depends on the optional scorer's freq). */
export class ReqMultiOptScorer extends ReqOptSumScorer {
  private readonly requiredCount: number;
  private readonly coords: ArrayLike<number>;

  constructor(reqScorer: Scorer, optScorer: Scorer, requiredCount: number, coords: ArrayLike<number>) {
    super(reqScorer, optScorer);
    this.requiredCount = requiredCount;
    this.coords = coords;
  }

  override score(): number {
    // TODO: sum into a double and cast to float if we ever send required clauses to BS1
    const curDoc = this.reqScorer.docID();
    const reqScore = this.reqScorer.score();
    if (this.optScorer === null) {
      return Math.fround(reqScore * this.coords[this.requiredCount]!);
    }

    let optScorerDoc = this.optScorer.docID();
    if (optScorerDoc < curDoc && (optScorerDoc = this.optScorer.advance(curDoc)) === DocIdSetIterator.NO_MORE_DOCS) {
      this.optScorer = null;
      return Math.fround(reqScore * this.coords[this.requiredCount]!);
    }

    return optScorerDoc === curDoc
      ? Math.fround(Math.fround(reqScore + this.optScorer.score()) * this.coords[this.requiredCount + this.optScorer.freq()]!)
      : Math.fround(reqScore * this.coords[this.requiredCount]!);
  }
}

/** Java: static nested classes of BooleanTopLevelScorers. */
export const BooleanTopLevelScorers = { BoostedScorer, CoordinatingConjunctionScorer, ReqSingleOptScorer, ReqMultiOptScorer } as const;
