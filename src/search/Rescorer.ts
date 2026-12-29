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

// Port of org.apache.lucene.search.Rescorer (Lucene 5.2.1).

import type { Explanation } from "./Explanation.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import type { TopDocs } from "./TopDocs.js";

/** Re-scores the topN results ({@link TopDocs}) from an original query. See {@link QueryRescorer} for an actual implementation. Typically, you run a low-cost first-pass query across the entire index, collecting the top few hundred hits perhaps, and then use this class to mix in a more costly second pass scoring. */
export abstract class Rescorer {
  /** Rescore an initial first-pass {@link TopDocs}. */
  abstract rescore(searcher: IndexSearcher, firstPassTopDocs: TopDocs, topN: number): TopDocs;

  /** Explains how the score for the specified document was computed. */
  abstract explain(searcher: IndexSearcher, firstPassExplanation: Explanation, docID: number): Explanation;
}
