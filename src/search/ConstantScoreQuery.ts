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
// Port of org.apache.lucene.search.ConstantScoreQuery (Lucene 5.2.1).

import { NullPointerException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Bits } from "../util/Bits.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { BulkScorer } from "./BulkScorer.js";
import { ConstantScoreWeight } from "./ConstantScoreWeight.js";
import { FilterLeafCollector } from "./FilterLeafCollector.js";
import { FilterScorer } from "./FilterScorer.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import type { LeafCollector } from "./LeafCollector.js";
import { Query } from "./Query.js";
import { ChildScorer } from "./Scorer.js";
import type { Scorer } from "./Scorer.js";
import type { Weight } from "./Weight.js";

/** A query that wraps another query and simply returns a constant score equal to the query boost for every document that matches the query. It therefore simply strips of all scores and returns a constant one. */
export class ConstantScoreQuery extends Query {
  protected readonly query: Query;

  /** Strips off scores from the passed in Query. The hits will get a constant score dependent on the boost factor of this query. */
  constructor(query: Query) {
    super();
    if (query === null || query === undefined) throw new NullPointerException("Query must not be null");
    this.query = query;
  }

  /** Returns the encapsulated query. */
  getQuery(): Query {
    return this.query;
  }

  override rewrite(reader: IndexReader): Query {
    let rewritten = this.query.rewrite(reader);

    if (rewritten.constructor === this.constructor) {
      // our single clause is a ConstantScoreQuery; no need to nest
      if (this.getBoost() !== rewritten.getBoost()) {
        rewritten = rewritten.clone();
        rewritten.setBoost(this.getBoost());
      }
      return rewritten;
    }

    if (rewritten !== this.query) {
      rewritten = new ConstantScoreQuery(rewritten);
      rewritten.setBoost(this.getBoost());
      return rewritten;
    }

    // Nothing to rewrite
    return this;
  }

  override createWeight(searcher: IndexSearcher, needsScores: boolean): Weight {
    const innerWeight = searcher.createWeight(this.query, false);
    if (needsScores) {
      return new ConstantScoreQueryWeight(this, innerWeight);
    }
    return innerWeight;
  }

  toStringField(field: string): string {
    return "ConstantScore(" + this.query.toString(field) + ")" + ToStringUtils.boost(this.getBoost());
  }

  override equals(o: unknown): boolean {
    if (this === o) return true;
    if (!super.equals(o)) return false;
    if (o instanceof ConstantScoreQuery) {
      return this.query.equals(o.query);
    }
    return false;
  }

  override hashCode(): number {
    return (Math.imul(31, super.hashCode()) + this.query.hashCode()) | 0;
  }
}

/** We return this as our {@link BulkScorer} so that if the CSQ wraps a query with its own optimized top-level scorer (e.g. BooleanScorer) we can use that top-level scorer. */
export class ConstantBulkScorer extends BulkScorer {
  private readonly bulkScorer: BulkScorer;
  private readonly weight: Weight;
  private readonly theScore: number;

  constructor(bulkScorer: BulkScorer, weight: Weight, theScore: number) {
    super();
    this.bulkScorer = bulkScorer;
    this.weight = weight;
    this.theScore = theScore;
  }

  protected scoreRange(collector: LeafCollector, min: number, max: number): number {
    return this.bulkScorer.score(this.wrapCollector(collector), min, max);
  }

  private wrapCollector(collector: LeafCollector): LeafCollector {
    const theScore = this.theScore;
    return new (class extends FilterLeafCollector {
      override setScorer(scorer: Scorer): void {
        // we must filter the scorer so that it returns the constant score
        this.in_.setScorer(
          new (class extends FilterScorer {
            override score(): number {
              return theScore;
            }
          })(scorer),
        );
      }
    })(collector);
  }

  cost(): number {
    return this.bulkScorer.cost();
  }
}

class ConstantScoreQueryWeight extends ConstantScoreWeight {
  private readonly innerWeight: Weight;

  constructor(query: ConstantScoreQuery, innerWeight: Weight) {
    super(query);
    this.innerWeight = innerWeight;
  }

  override bulkScorer(context: LeafReaderContext, acceptDocs: Bits | null): BulkScorer | null {
    const innerScorer = this.innerWeight.bulkScorer(context, acceptDocs);
    if (innerScorer === null) return null;
    return new ConstantBulkScorer(innerScorer, this, this.score());
  }

  scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
    const innerScorer = this.innerWeight.scorer(context, acceptDocs);
    if (innerScorer === null) return null;
    const score = this.score();
    return new (class extends FilterScorer {
      override score(): number {
        return score;
      }
      override getChildren(): readonly ChildScorer[] {
        return [new ChildScorer(innerScorer, "constant")];
      }
    })(innerScorer);
  }
}
