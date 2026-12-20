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

// Port of org.apache.lucene.search.Weight (Lucene 5.2.1).
// Deviation: Set<Term> is a JS Set whose members are de-duplicated by Term.equals (see addTerm in termSet.ts).

import { NullPointerException } from "../errors.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Term } from "../index/Term.js";
import type { Bits } from "../util/Bits.js";
import { BulkScorer } from "./BulkScorer.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import type { Explanation } from "./Explanation.js";
import type { LeafCollector } from "./LeafCollector.js";
import type { Query } from "./Query.js";
import type { Scorer } from "./Scorer.js";

/**
 * Expert: Calculate query weights and build query scorers.
 * <p>The purpose of {@link Weight} is to ensure searching does not modify a {@link Query}, so that a {@link Query}
 * instance can be reused.
 */
export abstract class Weight {
  protected readonly parentQuery: Query;

  /** Sole constructor, typically invoked by sub-classes. */
  protected constructor(query: Query) {
    this.parentQuery = query;
  }

  /** Expert: adds all terms occurring in this query to the terms set. If the {@link Weight} was created with needsScores == true then this method will only extract terms which are used for scoring, otherwise it will extract all terms which are used for matching. */
  abstract extractTerms(terms: Set<Term>): void;

  /** An explanation of the score computation for the named document. */
  abstract explain(context: LeafReaderContext, doc: number): Explanation;

  /** The query that this concerns. */
  getQuery(): Query {
    return this.parentQuery;
  }

  /** The value for normalization of contained query clauses (e.g. sum of squared weights). */
  abstract getValueForNormalization(): number;

  /** Assigns the query normalization factor and boost from parent queries to this. */
  abstract normalize(norm: number, topLevelBoost: number): void;

  /** Returns a {@link Scorer} which scores documents in/out-of order according to <code>scoreDocsInOrder</code>. */
  abstract scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null;

  /** Optional method, to return a {@link BulkScorer} to score the query and send hits to a {@link Collector}. */
  bulkScorer(context: LeafReaderContext, acceptDocs: Bits | null): BulkScorer | null {
    const scorer = this.scorer(context, acceptDocs);
    if (scorer === null) {
      // No docs match
      return null;
    }

    // This impl always scores docs in order, so we can ignore scoreDocsInOrder:
    return new DefaultBulkScorer(scorer);
  }
}

/** Just wraps a Scorer and performs top scoring using it. */
export class DefaultBulkScorer extends BulkScorer {
  private readonly scorer: Scorer;

  constructor(scorer: Scorer) {
    super();
    if (scorer === null || scorer === undefined) {
      throw new NullPointerException();
    }
    this.scorer = scorer;
  }

  cost(): number {
    return this.scorer.cost();
  }

  protected scoreRange(collector: LeafCollector, min: number, max: number): number {
    collector.setScorer(this.scorer);
    if (this.scorer.docID() === -1 && min === 0 && max === DocIdSetIterator.NO_MORE_DOCS) {
      DefaultBulkScorer.scoreAll(collector, this.scorer);
      return DocIdSetIterator.NO_MORE_DOCS;
    } else {
      let doc = this.scorer.docID();
      if (doc < min) {
        doc = this.scorer.advance(min);
      }
      return DefaultBulkScorer.scoreRange(collector, this.scorer, doc, max);
    }
  }

  /** Specialized method to bulk-score a range of hits; we separate this from {@link #scoreAll} to help out hotspot. */
  static scoreRange(collector: LeafCollector, scorer: Scorer, currentDoc: number, end: number): number {
    while (currentDoc < end) {
      collector.collect(currentDoc);
      currentDoc = scorer.nextDoc();
    }
    return currentDoc;
  }

  /** Specialized method to bulk-score all hits; we separate this from {@link #scoreRange} to help out hotspot. */
  static scoreAll(collector: LeafCollector, scorer: Scorer): void {
    for (let doc = scorer.nextDoc(); doc !== DocIdSetIterator.NO_MORE_DOCS; doc = scorer.nextDoc()) {
      collector.collect(doc);
    }
  }
}
