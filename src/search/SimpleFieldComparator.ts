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

// Port of org.apache.lucene.search.SimpleFieldComparator (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { FieldComparator } from "./FieldComparator.js";
import type { LeafFieldComparator } from "./LeafFieldComparator.js";
import type { Scorer } from "./Scorer.js";

/** Base FieldComparator class for implementations that only need a single "leaf" implementation: it is both the top-level comparator and the per-segment {@link LeafFieldComparator}. */
export abstract class SimpleFieldComparator<T> extends FieldComparator<T> implements LeafFieldComparator {
  abstract setBottom(slot: number): void;
  abstract compareBottom(doc: number): number;
  abstract compareTop(doc: number): number;
  abstract copy(slot: number, doc: number): void;

  /** This method is called before collecting <code>context</code>. */
  protected abstract doSetNextReader(context: LeafReaderContext): void;

  getLeafComparator(context: LeafReaderContext): LeafFieldComparator {
    this.doSetNextReader(context);
    return this;
  }

  setScorer(_scorer: Scorer): void {}
}
