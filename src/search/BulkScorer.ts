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

// Port of org.apache.lucene.search.BulkScorer (Lucene 5.2.1).
// Deviation: Java overloads score(collector) / score(collector, min, max): the TS base class keeps both overloads in
// score(); subclasses implement the abstract score(collector, min, max) under the name scoreRange().

import { lassert } from "../util/assertions.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import type { LeafCollector } from "./LeafCollector.js";

/** This class is used to score a range of documents at once, and is returned by {@link Weight#bulkScorer}. */
export abstract class BulkScorer {
  /** Scores and collects all matching documents. */
  score(collector: LeafCollector): void;
  /**
   * Collects matching documents in a range.
   * @param min Score starting at, including, this document
   * @param max Score up to, but not including, this doc
   * @return an under-estimate of the next matching doc after max
   */
  score(collector: LeafCollector, min: number, max: number): number;
  score(collector: LeafCollector, min?: number, max?: number): number | void {
    if (min === undefined) {
      const next = this.score(collector, 0, DocIdSetIterator.NO_MORE_DOCS);
      lassert(() => next === DocIdSetIterator.NO_MORE_DOCS);
      return;
    }
    return this.scoreRange(collector, min, max!);
  }

  /** The abstract Java method score(collector, min, max): collects matching documents in a range [min, max). */
  protected abstract scoreRange(collector: LeafCollector, min: number, max: number): number;

  /** Same as {@link DocIdSetIterator#cost} for bulk scorers. */
  abstract cost(): number;
}
