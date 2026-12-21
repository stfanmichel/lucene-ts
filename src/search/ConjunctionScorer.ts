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

// Port of org.apache.lucene.search.ConjunctionScorer (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { lassert } from "../util/assertions.js";
import { ChildScorer, Scorer } from "./Scorer.js";
import { ConjunctionDISI } from "./ConjunctionDISI.js";
import type { DocIdSetIterator } from "./DocIdSetIterator.js";
import type { TwoPhaseIterator } from "./TwoPhaseIterator.js";
import type { Weight } from "./Weight.js";

/** Scorer for conjunctions, sets of queries, all of which are required. */
export class ConjunctionScorer extends Scorer {
  private readonly disi: ConjunctionDISI;
  private readonly scorers: Scorer[];
  private readonly coord: number;

  /** Create a new {@link ConjunctionScorer}, note that <code>scorers</code> must be a subset of <code>required</code>. */
  constructor(weight: Weight, required: readonly DocIdSetIterator[], scorers: readonly Scorer[], coord: number = 1.0) {
    super(weight);
    lassert(() => scorers.every((s) => required.includes(s)));
    this.coord = Math.fround(coord);
    this.disi = ConjunctionDISI.intersect(required);
    this.scorers = [...scorers];
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    return this.disi.asTwoPhaseIterator();
  }

  advance(target: number): number {
    return this.disi.advance(target);
  }

  docID(): number {
    return this.disi.docID();
  }

  nextDoc(): number {
    return this.disi.nextDoc();
  }

  score(): number {
    let sum = 0.0;
    for (const scorer of this.scorers) {
      sum += scorer.score();
    }
    return Math.fround(this.coord * Math.fround(sum));
  }

  freq(): number {
    return this.scorers.length;
  }

  cost(): number {
    return this.disi.cost();
  }

  override getChildren(): readonly ChildScorer[] {
    const children: ChildScorer[] = [];
    for (const scorer of this.scorers) {
      children.push(new ChildScorer(scorer, "MUST"));
    }
    return children;
  }
}
