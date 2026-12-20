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

// Port of org.apache.lucene.search.TopScoreDocCollector (Lucene 5.2.1).

import { IllegalArgumentException } from "../errors.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { lassert } from "../util/assertions.js";
import { HitQueue } from "./HitQueue.js";
import type { LeafCollector } from "./LeafCollector.js";
import { ScoreDoc } from "./ScoreDoc.js";
import type { Scorer } from "./Scorer.js";
import { TopDocs } from "./TopDocs.js";
import { TopDocsCollector } from "./TopDocsCollector.js";

/** Base class for the collector impls. */
abstract class ScorerLeafCollector implements LeafCollector {
  scorer!: Scorer;

  setScorer(scorer: Scorer): void {
    this.scorer = scorer;
  }

  abstract collect(doc: number): void;
}

/**
 * A {@link Collector} implementation that collects the top-scoring hits, returning them as a {@link TopDocs}. This is
 * used by {@link IndexSearcher} to implement {@link TopDocs}-based search. Hits are sorted by score descending and then
 * (when the scores are tied) docID ascending.
 */
export abstract class TopScoreDocCollector extends TopDocsCollector<ScoreDoc> {
  /** @internal package-private in Java */
  pqTop: ScoreDoc;

  /** Creates a new {@link TopScoreDocCollector} given the number of hits to collect and the number of hits to count. */
  static create(numHits: number, after: ScoreDoc | null = null): TopScoreDocCollector {
    if (numHits <= 0) {
      throw new IllegalArgumentException("numHits must be > 0; please use TotalHitCountCollector if you just need the total hit count");
    }

    if (after === null) {
      return new SimpleTopScoreDocCollector(numHits);
    } else {
      return new PagingTopScoreDocCollector(numHits, after);
    }
  }

  // Java: package-private constructor
  protected constructor(numHits: number) {
    super(new HitQueue(numHits, true));
    // HitQueue implements getSentinelObject to return a ScoreDoc, so we know that at this point top() is already initialized.
    this.pqTop = this.pq.top()!;
  }

  protected override newTopDocs(results: ScoreDoc[] | null, start: number): TopDocs {
    if (results === null) {
      return TopDocsCollector.EMPTY_TOPDOCS;
    }

    // We need to compute maxScore in order to set it in TopDocs. If start == 0, it means the largest element is already
    // in results, use its score as maxScore. Otherwise pop everything else, until the largest element is extracted and
    // use its score as maxScore.
    let maxScore = Number.NaN;
    if (start === 0) {
      maxScore = results[0]!.score;
    } else {
      for (let i = this.pq.size(); i > 1; i--) {
        this.pq.pop();
      }
      maxScore = this.pq.pop()!.score;
    }

    return new TopDocs(this.totalHits, results, maxScore);
  }

  needsScores(): boolean {
    return true;
  }

  /** @internal accessors for the inner collectors (Java inner classes share the outer fields) */
  incTotalHits(): void {
    this.totalHits++;
  }
}

// Assumes docs are scored in order.
class SimpleTopScoreDocCollector extends TopScoreDocCollector {
  constructor(numHits: number) {
    super(numHits);
  }

  getLeafCollector(context: LeafReaderContext): LeafCollector {
    const docBase = context.docBase;
    const self = this;
    return new (class extends ScorerLeafCollector {
      collect(doc: number): void {
        const score = this.scorer.score();

        // This collector cannot handle these scores:
        lassert(() => score !== Number.NEGATIVE_INFINITY);
        lassert(() => !Number.isNaN(score));

        self.incTotalHits();
        if (score <= self.pqTop.score) {
          // Since docs are returned in-order (i.e., increasing doc Id), a document with equal score to pqTop.score cannot
          // compete since HitQueue favors documents with lower doc Ids. Therefore reject those docs too.
          return;
        }
        self.pqTop.doc = doc + docBase;
        self.pqTop.score = score;
        self.pqTop = self.pq.updateTop()!;
      }
    })();
  }
}

class PagingTopScoreDocCollector extends TopScoreDocCollector {
  private readonly after: ScoreDoc;
  private collectedHits: number;

  constructor(numHits: number, after: ScoreDoc) {
    super(numHits);
    this.after = after;
    this.collectedHits = 0;
  }

  protected override topDocsSize(): number {
    return this.collectedHits < this.pq.size() ? this.collectedHits : this.pq.size();
  }

  protected override newTopDocs(results: ScoreDoc[] | null, start: number): TopDocs {
    return results === null ? new TopDocs(this.totalHits, [], Number.NaN) : new TopDocs(this.totalHits, results);
  }

  getLeafCollector(context: LeafReaderContext): LeafCollector {
    const docBase = context.docBase;
    const afterDoc = (this.after.doc - context.docBase) | 0;
    const self = this;
    return new (class extends ScorerLeafCollector {
      collect(doc: number): void {
        const score = this.scorer.score();

        // This collector cannot handle these scores:
        lassert(() => score !== Number.NEGATIVE_INFINITY);
        lassert(() => !Number.isNaN(score));

        self.incTotalHits();

        if (score > self.after.score || (score === self.after.score && doc <= afterDoc)) {
          // hit was collected on a previous page
          return;
        }

        if (score <= self.pqTop.score) {
          // Since docs are returned in-order (i.e., increasing doc Id), a document with equal score to pqTop.score cannot
          // compete since HitQueue favors documents with lower doc Ids. Therefore reject those docs too.
          return;
        }
        self.collectedHits++;
        self.pqTop.doc = doc + docBase;
        self.pqTop.score = score;
        self.pqTop = self.pq.updateTop()!;
      }
    })();
  }
}
