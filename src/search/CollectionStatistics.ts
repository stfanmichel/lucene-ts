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

// Port of org.apache.lucene.search.CollectionStatistics (Lucene 5.2.1). Java long counters are numbers.

import { lassert } from "../util/assertions.js";

/** Contains statistics for a collection (field) */
export class CollectionStatistics {
  private readonly field_: string;
  private readonly maxDoc_: number;
  private readonly docCount_: number;
  private readonly sumTotalTermFreq_: number;
  private readonly sumDocFreq_: number;

  /** Creates statistics instance for a collection (field). */
  constructor(field: string, maxDoc: number, docCount: number, sumTotalTermFreq: number, sumDocFreq: number) {
    lassert(() => maxDoc >= 0);
    lassert(() => docCount >= -1 && docCount <= maxDoc); // #docs with field must be <= #docs
    lassert(() => sumDocFreq === -1 || sumDocFreq >= docCount); // #postings must be >= #docs with field
    lassert(() => sumTotalTermFreq === -1 || sumTotalTermFreq >= sumDocFreq); // #positions must be >= #postings
    this.field_ = field;
    this.maxDoc_ = maxDoc;
    this.docCount_ = docCount;
    this.sumTotalTermFreq_ = sumTotalTermFreq;
    this.sumDocFreq_ = sumDocFreq;
  }

  /** returns the field name */
  field(): string {
    return this.field_;
  }

  /** returns the total number of documents, regardless of whether they all contain values for this field. */
  maxDoc(): number {
    return this.maxDoc_;
  }

  /** returns the total number of documents that have at least one term for this field, or -1 if this measure isn't stored by the codec. */
  docCount(): number {
    return this.docCount_;
  }

  /** returns the total number of tokens for this field, or -1 if this measure isn't stored by the codec. */
  sumTotalTermFreq(): number {
    return this.sumTotalTermFreq_;
  }

  /** returns the total number of postings for this field, or -1 if this measure isn't stored by the codec. */
  sumDocFreq(): number {
    return this.sumDocFreq_;
  }
}
