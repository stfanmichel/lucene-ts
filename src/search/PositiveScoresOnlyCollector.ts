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

// Port of org.apache.lucene.search.PositiveScoresOnlyCollector (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Collector } from "./Collector.js";
import { FilterCollector } from "./FilterCollector.js";
import { FilterLeafCollector } from "./FilterLeafCollector.js";
import type { LeafCollector } from "./LeafCollector.js";
import { ScoreCachingWrappingScorer } from "./ScoreCachingWrappingScorer.js";
import type { Scorer } from "./Scorer.js";

/** A {@link Collector} implementation which wraps another {@link Collector} and makes sure only documents with scores &gt; 0 are collected. */
export class PositiveScoresOnlyCollector extends FilterCollector {
  constructor(in_: Collector) {
    super(in_);
  }

  override getLeafCollector(context: LeafReaderContext): LeafCollector {
    return new (class extends FilterLeafCollector {
      private scorer: Scorer | null = null;

      constructor(inner: LeafCollector) {
        super(inner);
      }

      override setScorer(scorer: Scorer): void {
        this.scorer = new ScoreCachingWrappingScorer(scorer);
        this.in_.setScorer(this.scorer);
      }

      override collect(doc: number): void {
        if (this.scorer!.score() > 0) {
          this.in_.collect(doc);
        }
      }
    })(super.getLeafCollector(context));
  }
}
