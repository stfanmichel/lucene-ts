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
// Port of org.apache.lucene.search.ScoreCachingWrappingScorer (Lucene 5.2.1).

import { FilterScorer } from "./FilterScorer.js";
import { ChildScorer } from "./Scorer.js";
import type { Scorer } from "./Scorer.js";

/** A {@link Scorer} which wraps another scorer and caches the score of the current document. */
export class ScoreCachingWrappingScorer extends FilterScorer {
  private curDoc = -1;
  private curScore = 0;

  /** Creates a new instance by wrapping the given scorer. */
  constructor(scorer: Scorer) {
    super(scorer);
  }

  override score(): number {
    const doc = this.in_.docID();
    if (doc !== this.curDoc) {
      this.curScore = this.in_.score();
      this.curDoc = doc;
    }
    return this.curScore;
  }

  override getChildren(): readonly ChildScorer[] {
    return [new ChildScorer(this.in_, "CACHED")];
  }
}
