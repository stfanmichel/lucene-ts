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

// Port of org.apache.lucene.search.SimpleCollector (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Collector } from "./Collector.js";
import type { LeafCollector } from "./LeafCollector.js";
import type { Scorer } from "./Scorer.js";

/** Base {@link Collector} implementation that is used to collect all contexts. */
export abstract class SimpleCollector implements Collector, LeafCollector {
  getLeafCollector(context: LeafReaderContext): LeafCollector {
    this.doSetNextReader(context);
    return this;
  }

  /** This method is called before collecting <code>context</code>. */
  protected doSetNextReader(_context: LeafReaderContext): void {}

  setScorer(_scorer: Scorer): void {
    // no-op by default
  }

  // note: SimpleCollector is an abstract class with the abstract collect(int) and needsScores() of its interfaces
  abstract collect(doc: number): void;

  abstract needsScores(): boolean;
}
