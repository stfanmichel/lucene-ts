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

// Port of org.apache.lucene.search.TermStatistics (Lucene 5.2.1). Java long counters are numbers.

import { lassert } from "../util/assertions.js";
import type { BytesRef } from "../util/BytesRef.js";

/** Contains statistics for a specific term */
export class TermStatistics {
  private readonly term_: BytesRef;
  private readonly docFreq_: number;
  private readonly totalTermFreq_: number;

  /** Creates statistics instance for a term. */
  constructor(term: BytesRef, docFreq: number, totalTermFreq: number) {
    lassert(() => docFreq >= 0);
    lassert(() => totalTermFreq === -1 || totalTermFreq >= docFreq); // #positions must be >= #postings
    this.term_ = term;
    this.docFreq_ = docFreq;
    this.totalTermFreq_ = totalTermFreq;
  }

  /** returns the term text */
  term(): BytesRef {
    return this.term_;
  }

  /** returns the number of documents this term occurs in */
  docFreq(): number {
    return this.docFreq_;
  }

  /** returns the total number of occurrences of this term */
  totalTermFreq(): number {
    return this.totalTermFreq_;
  }
}
