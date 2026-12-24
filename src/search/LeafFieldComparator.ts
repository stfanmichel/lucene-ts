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
// Port of org.apache.lucene.search.LeafFieldComparator (Lucene 5.2.1). Java interface -> TS interface.

import type { Scorer } from "./Scorer.js";

/** Expert: comparator that gets instantiated on each leaf from a top-level {@link FieldComparator} instance. */
export interface LeafFieldComparator {
  /** Set the bottom slot, ie the "weakest" (sorted last) entry in the queue. */
  setBottom(slot: number): void;

  /** Compare the bottom of the queue with this doc. */
  compareBottom(doc: number): number;

  /** Compare the top value with this doc. */
  compareTop(doc: number): number;

  /** This method is called when a new hit is competitive. */
  copy(slot: number, doc: number): void;

  /** Sets the Scorer to use in case a document's score is needed. */
  setScorer(scorer: Scorer): void;
}
