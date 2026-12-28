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

// Port of org.apache.lucene.search.FilteredQuery (Lucene 5.2.1).
// Deviations: FilterStrategy and its subclasses are module-level classes re-exposed as static members of FilteredQuery;
// strategies use identity equals/hashCode like in Java.

import { NullPointerException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Term } from "../index/Term.js";
import { lassert } from "../util/assertions.js";
import type { Bits } from "../util/Bits.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { Occur } from "./BooleanClause.js";
import { BooleanQuery } from "./BooleanQuery.js";
import { BulkScorer } from "./BulkScorer.js";
import { ConjunctionDISI } from "./ConjunctionDISI.js";
import type { DocIdSet } from "./DocIdSet.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import { Explanation } from "./Explanation.js";
import type { Filter } from "./Filter.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import type { LeafCollector } from "./LeafCollector.js";
import { Query } from "./Query.js";
import { ChildScorer, Scorer } from "./Scorer.js";
import { TwoPhaseIterator } from "./TwoPhaseIterator.js";
import { DefaultBulkScorer, Weight } from "./Weight.js";

let nextIdentityHash = 0x2f1a7b;

/** Abstract class that defines how the filter ({@link DocIdSet}) applied during document collection. */
export abstract class FilterStrategy {
  private readonly identityHash = (nextIdentityHash = (Math.imul(nextIdentityHash, 1103515245) + 12345) & 0x7fffffff);

  /** Returns a filtered {@link Scorer} based on this strategy. */
  abstract filteredScorer(context: LeafReaderContext, weight: Weight, docIdSet: DocIdSet): Scorer | null;

  /** Returns a filtered {@link BulkScorer} based on this strategy. This is an optional method: the default implementation just wraps {@link #filteredScorer}. */
  filteredBulkScorer(context: LeafReaderContext, weight: Weight, docIdSet: DocIdSet): BulkScorer | null {
    const scorer = this.filteredScorer(context, weight, docIdSet);
    if (scorer === null) {
      return null;
    }
    // This impl always scores docs in order, so we can ignore scoreDocsInOrder:
    return new DefaultBulkScorer(scorer);
  }

  equals(o: unknown): boolean {
    return this === o;
  }

  hashCode(): number {
    return this.identityHash;
  }
}

/** A scorer that consults the filter if a document was matched by the delegate scorer. */
class QueryFirstScorer extends Scorer {
  private readonly scorer: Scorer;
  private readonly filterBits: Bits;

  constructor(weight: Weight, filterBits: Bits, other: Scorer) {
    super(weight);
    this.scorer = other;
    this.filterBits = filterBits;
  }

  nextDoc(): number {
    let doc: number;
    for (;;) {
      doc = this.scorer.nextDoc();
      if (doc === DocIdSetIterator.NO_MORE_DOCS || this.filterBits.get(doc)) {
        return doc;
      }
    }
  }

  advance(target: number): number {
    const doc = this.scorer.advance(target);
    if (doc !== DocIdSetIterator.NO_MORE_DOCS && !this.filterBits.get(doc)) {
      return this.nextDoc();
    } else {
      return doc;
    }
  }

  docID(): number {
    return this.scorer.docID();
  }

  score(): number {
    return this.scorer.score();
  }

  freq(): number {
    return this.scorer.freq();
  }

  cost(): number {
    return this.scorer.cost();
  }

  override getChildren(): readonly ChildScorer[] {
    return [new ChildScorer(this.scorer, "FILTERED")];
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    const self = this;
    const inner = this.scorer.asTwoPhaseIterator();
    if (inner !== null) {
      const inner2: TwoPhaseIterator = inner;
      return new (class extends TwoPhaseIterator {
        constructor() {
          super(inner2.approximation());
        }
        matches(): boolean {
          return inner2.matches() && self.filterBits.get(self.scorer.docID());
        }
      })();
    } else {
      return new (class extends TwoPhaseIterator {
        constructor() {
          super(self.scorer);
        }
        matches(): boolean {
          return self.filterBits.get(self.scorer.docID());
        }
      })();
    }
  }
}

class QueryFirstBulkScorer extends BulkScorer {
  private readonly scorer: Scorer;
  private readonly filterBits: Bits;

  constructor(scorer: Scorer, filterBits: Bits) {
    super();
    this.scorer = scorer;
    this.filterBits = filterBits;
  }

  cost(): number {
    return this.scorer.cost();
  }

  protected scoreRange(collector: LeafCollector, min: number, maxDoc: number): number {
    // the normalization trick already applies the boost of this query, so we can use the wrapped scorer directly:
    collector.setScorer(this.scorer);
    if (this.scorer.docID() < min) {
      this.scorer.advance(min);
    }
    for (;;) {
      const scorerDoc = this.scorer.docID();
      if (scorerDoc < maxDoc) {
        if (this.filterBits.get(scorerDoc)) {
          collector.collect(scorerDoc);
        }
        this.scorer.nextDoc();
      } else {
        break;
      }
    }

    return this.scorer.docID();
  }
}

/** A Scorer that uses a "leap-frog" approach (also called "zig-zag join"). */
class LeapFrogScorer extends Scorer {
  private readonly conjunction: ConjunctionDISI;
  private readonly scorer: Scorer;

  constructor(weight: Weight, primary: DocIdSetIterator, secondary: DocIdSetIterator, scorer: Scorer) {
    super(weight);
    this.conjunction = ConjunctionDISI.intersect([primary, secondary]);
    this.scorer = scorer;
  }

  nextDoc(): number {
    return this.conjunction.nextDoc();
  }

  advance(target: number): number {
    return this.conjunction.advance(target);
  }

  docID(): number {
    return this.conjunction.docID();
  }

  override getChildren(): readonly ChildScorer[] {
    return [new ChildScorer(this.scorer, "FILTERED")];
  }

  cost(): number {
    return this.conjunction.cost();
  }

  score(): number {
    return this.scorer.score();
  }

  freq(): number {
    return this.scorer.freq();
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    return this.conjunction.asTwoPhaseIterator();
  }
}

/** A {@link FilterStrategy} that conditionally uses a random access filter if the given {@link DocIdSet} supports random access (returns a non-null value from {@link DocIdSet#bits()}) and {@link RandomAccessFilterStrategy#useRandomAccess(Bits, long)} returns true. Otherwise this strategy falls back to a "zig-zag join" ({@link FilteredQuery#LEAP_FROG_FILTER_FIRST_STRATEGY}) strategy. */
export class RandomAccessFilterStrategy extends FilterStrategy {
  filteredScorer(context: LeafReaderContext, weight: Weight, docIdSet: DocIdSet): Scorer | null {
    const filterIter = docIdSet.iterator();
    if (filterIter === null) {
      // this means the filter does not accept any documents.
      return null;
    }

    const filterAcceptDocs = docIdSet.bits();
    const useRandomAccess = filterAcceptDocs !== null && this.useRandomAccess(filterAcceptDocs, filterIter.cost());
    if (useRandomAccess) {
      // if we are using random access, we return the inner scorer, just with other acceptDocs
      return weight.scorer(context, filterAcceptDocs);
    } else {
      // we are gonna advance() this scorer, so we set inorder=true/toplevel=false
      // we pass null as acceptDocs, as our filter has already respected acceptDocs, no need to do twice
      const scorer = weight.scorer(context, null);
      return scorer === null ? null : new LeapFrogScorer(weight, filterIter, scorer, scorer);
    }
  }

  /** Expert: decides if a filter should be executed as "random-access" or not. Random-access means the filter "filters" in a similar way as deleted docs are filtered in Lucene. */
  protected useRandomAccess(bits: Bits, filterCost: number): boolean {
    // if the filter matches more than 1% of documents, we use random-access
    return filterCost * 100 > bits.length();
  }
}

class LeapFrogFilterStrategy extends FilterStrategy {
  private readonly scorerFirst: boolean;

  constructor(scorerFirst: boolean) {
    super();
    this.scorerFirst = scorerFirst;
  }

  filteredScorer(context: LeafReaderContext, weight: Weight, docIdSet: DocIdSet): Scorer | null {
    const filterIter = docIdSet.iterator();
    if (filterIter === null) {
      // this means the filter does not accept any documents.
      return null;
    }
    // we pass null as acceptDocs, as our filter has already respected acceptDocs, no need to do twice
    const scorer = weight.scorer(context, null);
    if (scorer === null) {
      return null;
    }

    if (this.scorerFirst) {
      return new LeapFrogScorer(weight, scorer, filterIter, scorer);
    } else {
      return new LeapFrogScorer(weight, filterIter, scorer, scorer);
    }
  }
}

class QueryFirstFilterStrategy extends FilterStrategy {
  filteredScorer(context: LeafReaderContext, weight: Weight, docIdSet: DocIdSet): Scorer | null {
    const filterAcceptDocs = docIdSet.bits();
    if (filterAcceptDocs === null) {
      // Filter does not provide random-access Bits; we can not currently use this strategy.
      return FilteredQuery.LEAP_FROG_QUERY_FIRST_STRATEGY.filteredScorer(context, weight, docIdSet);
    }
    const scorer = weight.scorer(context, null);
    return scorer === null ? null : new QueryFirstScorer(weight, filterAcceptDocs, scorer);
  }

  override filteredBulkScorer(context: LeafReaderContext, weight: Weight, docIdSet: DocIdSet): BulkScorer | null {
    const filterAcceptDocs = docIdSet.bits();
    if (filterAcceptDocs === null) {
      // Filter does not provide random-access Bits; we can not currently use this strategy.
      return FilteredQuery.LEAP_FROG_QUERY_FIRST_STRATEGY.filteredBulkScorer(context, weight, docIdSet);
    }
    const scorer = weight.scorer(context, null);
    return scorer === null ? null : new QueryFirstBulkScorer(scorer, filterAcceptDocs);
  }
}

/** A query that applies a filter to the results of another query. */
export class FilteredQuery extends Query {
  private readonly query: Query;
  private readonly filter: Filter;
  private readonly strategy: FilterStrategy;

  static readonly FilterStrategy = FilterStrategy;
  static readonly RandomAccessFilterStrategy = RandomAccessFilterStrategy;

  /** A {@link FilterStrategy} that conditionally uses a random access filter if the given {@link DocIdSet} supports random access. */
  static readonly RANDOM_ACCESS_FILTER_STRATEGY: FilterStrategy = new RandomAccessFilterStrategy();

  /** A filter strategy that uses a "leap-frog" approach (also called "zig-zag join"). The scorer and the filter take turns trying to advance to each other's next matching document, often jumping past the target document. */
  static readonly LEAP_FROG_FILTER_FIRST_STRATEGY: FilterStrategy = new LeapFrogFilterStrategy(false);

  /** A filter strategy that uses a "leap-frog" approach (also called "zig-zag join"), starting with the scorer. */
  static readonly LEAP_FROG_QUERY_FIRST_STRATEGY: FilterStrategy = new LeapFrogFilterStrategy(true);

  /** A filter strategy that advances the Query or rather its {@link Scorer} first and consults the filter {@link DocIdSet} for each matched document. */
  static readonly QUERY_FIRST_FILTER_STRATEGY: FilterStrategy = new QueryFirstFilterStrategy();

  /** Constructs a new query which applies a filter to the results of the original query. {@link Filter#getDocIdSet} will be called every time this query is used in a search. */
  constructor(query: Query, filter: Filter, strategy: FilterStrategy = FilteredQuery.RANDOM_ACCESS_FILTER_STRATEGY) {
    super();
    if (strategy === null || strategy === undefined) throw new NullPointerException("FilterStrategy must not be null");
    if (query === null || query === undefined) throw new NullPointerException("Query must not be null");
    if (filter === null || filter === undefined) throw new NullPointerException("Filter must not be null");
    this.strategy = strategy;
    this.query = query;
    this.filter = filter;
  }

  /** Returns a Weight that applies the filter to the enclosed query's Weight. */
  override createWeight(searcher: IndexSearcher, needsScores: boolean): Weight {
    const weight = this.query.createWeight(searcher, needsScores);
    const outer = this;
    return new (class extends Weight {
      constructor() {
        super(outer);
      }

      extractTerms(terms: Set<Term>): void {
        weight.extractTerms(terms);
      }

      getValueForNormalization(): number {
        return Math.fround(Math.fround(weight.getValueForNormalization() * outer.getBoost()) * outer.getBoost()); // boost sub-weight
      }

      normalize(norm: number, topLevelBoost: number): void {
        weight.normalize(norm, Math.fround(topLevelBoost * outer.getBoost())); // incorporate boost
      }

      explain(ir: LeafReaderContext, i: number): Explanation {
        const inner = weight.explain(ir, i);
        const f = outer.filter;
        const docIdSet = f.getDocIdSet(ir, ir.reader().getLiveDocs());
        let docIdSetIterator = docIdSet === null ? DocIdSetIterator.empty() : docIdSet.iterator();
        if (docIdSetIterator === null) {
          docIdSetIterator = DocIdSetIterator.empty();
        }
        if (docIdSetIterator.advance(i) === i) {
          return inner;
        } else {
          return Explanation.noMatch("failure to match filter: " + f.toString(), inner);
        }
      }

      scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
        lassert(() => outer.filter !== null);
        const filterDocIdSet = outer.filter.getDocIdSet(context, acceptDocs);
        if (filterDocIdSet === null) {
          // this means the filter does not accept any documents.
          return null;
        }
        return outer.strategy.filteredScorer(context, weight, filterDocIdSet);
      }

      override bulkScorer(context: LeafReaderContext, acceptDocs: Bits | null): BulkScorer | null {
        lassert(() => outer.filter !== null);
        const filterDocIdSet = outer.filter.getDocIdSet(context, acceptDocs);
        if (filterDocIdSet === null) {
          // this means the filter does not accept any documents.
          return null;
        }
        return outer.strategy.filteredBulkScorer(context, weight, filterDocIdSet);
      }
    })();
  }

  /** Rewrites the query and the filter; a rewritten non-Filter becomes a FILTER clause of a BooleanQuery. */
  override rewrite(reader: IndexReader): Query {
    const queryRewritten = this.query.rewrite(reader);
    const filterRewritten = this.filter.rewrite(reader);
    if (queryRewritten !== this.query || filterRewritten !== this.filter) {
      if (isFilter(filterRewritten)) {
        const rewritten = new FilteredQuery(queryRewritten, filterRewritten, this.strategy);
        rewritten.setBoost(this.getBoost());
        return rewritten;
      } else {
        const rewritten = new BooleanQuery();
        rewritten.add(queryRewritten, Occur.MUST);
        rewritten.add(filterRewritten, Occur.FILTER);
        rewritten.setBoost(this.getBoost());
        return rewritten;
      }
    }
    return this;
  }

  /** Returns this FilteredQuery's (unfiltered) Query */
  getQuery(): Query {
    return this.query;
  }

  /** Returns this FilteredQuery's filter */
  getFilter(): Filter {
    return this.filter;
  }

  /** Returns this FilteredQuery's {@link FilterStrategy} */
  getFilterStrategy(): FilterStrategy {
    return this.strategy;
  }

  /** Prints a user-readable version of this query. */
  toStringField(s: string): string {
    let buffer = "";
    buffer += "filtered(";
    buffer += this.query.toString(s);
    buffer += ")->";
    buffer += this.filter.toString();
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  /** Returns true iff <code>o</code> is equal to this. */
  override equals(o: unknown): boolean {
    if (o === this) return true;
    if (!super.equals(o)) return false;
    lassert(() => o instanceof FilteredQuery);
    const fq = o as FilteredQuery;
    return fq.query.equals(this.query) && fq.filter.equals(this.filter) && fq.strategy.equals(this.strategy);
  }

  /** Returns a hash code value for this object. */
  override hashCode(): number {
    let hash = super.hashCode();
    hash = (Math.imul(hash, 31) + this.strategy.hashCode()) | 0;
    hash = (Math.imul(hash, 31) + this.query.hashCode()) | 0;
    hash = (Math.imul(hash, 31) + this.filter.hashCode()) | 0;
    return hash;
  }
}

function isFilter(q: Query): q is Filter {
  return typeof (q as Filter).getDocIdSet === "function";
}
