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

// Port of org.apache.lucene.search.FakeScorer (Lucene 5.2.1).

import { UnsupportedOperationException } from "../errors.js";
import { ChildScorer, Scorer } from "./Scorer.js";
import type { Weight } from "./Weight.js";

/** Used by {@link BulkScorer}s that need to pass a {@link Scorer} to {@link LeafCollector#setScorer}. */
export class FakeScorer extends Scorer {
  score_ = 0;
  doc = -1;
  freq_ = 1;

  constructor() {
    super(null as unknown as Weight);
  }

  advance(_target: number): number {
    throw new UnsupportedOperationException("FakeScorer doesn't support advance(int)");
  }

  docID(): number {
    return this.doc;
  }

  freq(): number {
    return this.freq_;
  }

  nextDoc(): number {
    throw new UnsupportedOperationException("FakeScorer doesn't support nextDoc()");
  }

  score(): number {
    return this.score_;
  }

  cost(): number {
    return 1;
  }

  override getWeight(): Weight {
    throw new UnsupportedOperationException();
  }

  override getChildren(): readonly ChildScorer[] {
    throw new UnsupportedOperationException();
  }
}
