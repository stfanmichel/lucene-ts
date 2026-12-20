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

// Port of org.apache.lucene.search.LeafCollector (Lucene 5.2.1). Java interface -> TS interface.

import type { Scorer } from "./Scorer.js";

/**
 * Collector decouples the score from the collected doc: the {@link Scorer} is passed to {@link #setScorer} and the
 * collector pulls scores from it on demand (see {@link Collector}).
 */
export interface LeafCollector {
  /** Called before successive calls to {@link #collect(int)}. Implementations that need the score of the current document (passed-in to {@link #collect(int)}), should save the passed-in Scorer and call scorer.score() when needed. */
  setScorer(scorer: Scorer): void;

  /** Called once for every document matching a query, with the unbased document number. */
  collect(doc: number): void;
}
