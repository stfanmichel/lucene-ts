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

// Port of org.apache.lucene.search.Scorer (Lucene 5.2.1).

import { DocIdSetIterator } from "./DocIdSetIterator.js";
import type { TwoPhaseIterator } from "./TwoPhaseIterator.js";
import type { Weight } from "./Weight.js";

/** A child scorer and its relationship to its parent. */
export class ChildScorer {
  /** Child Scorer. (note this is typically a direct child, and may itself also have children). */
  readonly child: Scorer;
  /** An arbitrary string relating this scorer to the parent. */
  readonly relationship: string;

  /** Creates a new ChildScorer node with the specified relationship. */
  constructor(child: Scorer, relationship: string) {
    this.child = child;
    this.relationship = relationship;
  }
}

/**
 * Expert: Common scoring functionality for different types of queries.
 * <p>A <code>Scorer</code> iterates over documents matching a query in increasing order of doc Id.
 */
export abstract class Scorer extends DocIdSetIterator {
  /** the Scorer's parent Weight. in some cases this may be null */
  protected readonly weight: Weight;

  /** Constructs a Scorer */
  protected constructor(weight: Weight) {
    super();
    this.weight = weight;
  }

  /** Returns the score of the current document matching the query (a float). Initially invalid, until {@link #nextDoc()} or {@link #advance(int)} is called the first time, or when called from within {@link LeafCollector#collect}. */
  abstract score(): number;

  /** Returns the freq of this Scorer on the current document */
  abstract freq(): number;

  /** returns parent Weight */
  getWeight(): Weight {
    return this.weight;
  }

  /** Returns child sub-scorers */
  getChildren(): readonly ChildScorer[] {
    return [];
  }

  /** Optional method: Return a {@link TwoPhaseIterator} view of this {@link Scorer}. A return value of <code>null</code> indicates that two-phase iteration is not supported. */
  asTwoPhaseIterator(): TwoPhaseIterator | null {
    return null;
  }
}

