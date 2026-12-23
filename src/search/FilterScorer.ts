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

// Port of org.apache.lucene.search.FilterScorer (Lucene 5.2.1).

import { Scorer } from "./Scorer.js";
import type { TwoPhaseIterator } from "./TwoPhaseIterator.js";
import type { Weight } from "./Weight.js";

/** A {@link FilterScorer} contains another {@link Scorer}, which it uses as its basic source of data, possibly transforming the data along the way or providing additional functionality. */
export abstract class FilterScorer extends Scorer {
  protected readonly in_: Scorer;

  /** Create a new FilterScorer */
  constructor(in_: Scorer);
  /** Create a new FilterScorer with a specific weight */
  constructor(in_: Scorer, weight: Weight);
  constructor(in_: Scorer, weight?: Weight) {
    // Java reads the protected field in.weight (FakeScorer.getWeight() throws)
    super(weight === undefined ? (in_ as unknown as { weight: Weight }).weight : weight);
    this.in_ = in_;
  }

  score(): number {
    return this.in_.score();
  }

  freq(): number {
    return this.in_.freq();
  }

  docID(): number {
    return this.in_.docID();
  }

  nextDoc(): number {
    return this.in_.nextDoc();
  }

  advance(target: number): number {
    return this.in_.advance(target);
  }

  cost(): number {
    return this.in_.cost();
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    return this.in_.asTwoPhaseIterator();
  }
}

