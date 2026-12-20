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

// Port of org.apache.lucene.search.TopDocsCollector (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { PriorityQueue } from "../util/PriorityQueue.js";
import type { Collector } from "./Collector.js";
import type { LeafCollector } from "./LeafCollector.js";
import { ScoreDoc } from "./ScoreDoc.js";
import { TopDocs } from "./TopDocs.js";

/**
 * A base class for all collectors that return a {@link TopDocs} output. This collector allows easy extension by
 * providing a single constructor which accepts a {@link PriorityQueue} as well as protected members for that priority
 * queue and a counter of the number of total hits.
 */
export abstract class TopDocsCollector<T extends ScoreDoc> implements Collector {
  /** This is used in case topDocs() is called with illegal parameters, or there simply aren't (enough) results. */
  protected static readonly EMPTY_TOPDOCS = new TopDocs(0, [], Number.NaN);

  /** The priority queue which holds the top documents. Note that different implementations of PriorityQueue give different meaning to 'top documents'. HitQueue for example aggregates the top scoring documents, while other PQ implementations may hold documents sorted by other criteria. */
  protected pq: PriorityQueue<T>;

  /** The total number of documents that the collector encountered. */
  protected totalHits = 0;

  protected constructor(pq: PriorityQueue<T>) {
    this.pq = pq;
  }

  /** Populates the results array with the ScoreDoc instances. This can be overridden in case a different ScoreDoc type should be returned. */
  protected populateResults(results: ScoreDoc[], howMany: number): void {
    for (let i = howMany - 1; i >= 0; i--) {
      results[i] = this.pq.pop()!;
    }
  }

  /** Returns a {@link TopDocs} instance containing the given results. If <code>results</code> is null it means there are no results to return, either because there were 0 calls to collect() or because the arguments to topDocs were invalid. */
  protected newTopDocs(results: ScoreDoc[] | null, _start: number): TopDocs {
    return results === null ? TopDocsCollector.EMPTY_TOPDOCS : new TopDocs(this.totalHits, results);
  }

  /** The total number of documents that matched this query. */
  getTotalHits(): number {
    return this.totalHits;
  }

  /** The number of valid PQ entries */
  protected topDocsSize(): number {
    // In case pq was populated with sentinel values, there might be less results than pq.size(). Therefore return all
    // results until either pq.size() or totalHits.
    return this.totalHits < this.pq.size() ? this.totalHits : this.pq.size();
  }

  /** Returns the top docs that were collected by this collector, or the docs starting at <code>start</code> and taking up to <code>howMany</code> (default: all). */
  topDocs(start: number = 0, howMany?: number): TopDocs {
    // In case pq was populated with sentinel values, there might be less results than pq.size(). Therefore return all
    // results until either pq.size() or totalHits.
    const size = this.topDocsSize();
    if (howMany === undefined) howMany = size;

    // Don't bother to throw an exception, just return an empty TopDocs in case the parameters are invalid or out of range.
    // TODO: shouldn't we throw IAE if apps give bad params here so they dont have sneaky silent bugs?
    if (start < 0 || start >= size || howMany <= 0) {
      return this.newTopDocs(null, start);
    }

    // We know that start < pqsize, so just fix howMany.
    howMany = Math.min(size - start, howMany);
    const results = new Array<ScoreDoc>(howMany);

    // pq's pop() returns the 'least' element in the queue, therefore need to discard the first ones, until we reach the
    // requested range. Note that this loop will usually not be executed, since the common usage should be that the caller
    // asks for the last howMany results. However it's needed here for completeness.
    for (let i = this.pq.size() - start - howMany; i > 0; i--) {
      this.pq.pop();
    }

    // Get the requested results from pq.
    this.populateResults(results, howMany);

    return this.newTopDocs(results, start);
  }

  abstract getLeafCollector(context: LeafReaderContext): LeafCollector;

  abstract needsScores(): boolean;
}
