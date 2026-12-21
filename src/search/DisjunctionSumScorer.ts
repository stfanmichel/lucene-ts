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

// Port of org.apache.lucene.search.DisjunctionSumScorer (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { DisjunctionScorer } from "./DisjunctionScorer.js";
import type { DisiWrapper } from "./DisiWrapper.js";
import type { Scorer } from "./Scorer.js";
import type { Weight } from "./Weight.js";

/** A Scorer for OR like queries, counterpart of <code>ConjunctionScorer</code>. */
export class DisjunctionSumScorer extends DisjunctionScorer {
  private readonly coord: ArrayLike<number>;

  /** Construct a <code>DisjunctionScorer</code>. */
  constructor(weight: Weight, subScorers: readonly Scorer[], coord: ArrayLike<number>, needsScores: boolean) {
    super(weight, subScorers, needsScores);
    this.coord = coord;
  }

  protected scoreList(topList: DisiWrapper<Scorer>): number {
    let score = 0;
    let freq = 0;
    for (let w: DisiWrapper<Scorer> | null = topList; w !== null; w = w.next) {
      score += w.iterator.score();
      freq += 1;
    }
    return Math.fround(Math.fround(score) * this.coord[freq]!);
  }
}
