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

// Port of org.apache.lucene.search.DisjunctionDISIApproximation (Lucene 5.2.1).

import type { DisiPriorityQueue } from "./DisiPriorityQueue.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";

/** A {@link DocIdSetIterator} which is a disjunction of the approximations of the provided iterators. */
export class DisjunctionDISIApproximation<Iter extends DocIdSetIterator> extends DocIdSetIterator {
  private readonly subIterators: DisiPriorityQueue<Iter>;
  private readonly cost_: number;

  constructor(subIterators: DisiPriorityQueue<Iter>) {
    super();
    this.subIterators = subIterators;
    let cost = 0;
    for (const w of subIterators) {
      cost += w.cost;
    }
    this.cost_ = cost;
  }

  cost(): number {
    return this.cost_;
  }

  docID(): number {
    return this.subIterators.top().doc;
  }

  nextDoc(): number {
    let top = this.subIterators.top();
    const doc = top.doc;
    do {
      top.doc = top.approximation.nextDoc();
      top = this.subIterators.updateTop();
    } while (top.doc === doc);

    return top.doc;
  }

  advance(target: number): number {
    let top = this.subIterators.top();
    do {
      top.doc = top.approximation.advance(target);
      top = this.subIterators.updateTop();
    } while (top.doc < target);

    return top.doc;
  }
}
