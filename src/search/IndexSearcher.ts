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

// Port of org.apache.lucene.search.IndexSearcher (Lucene 5.2.1).
// Deviations (read path first):
//  - single-threaded: the ExecutorService / LeafSlice parallel search is not ported (search always runs on the calling thread);
//  - QueryCache / QueryCachingPolicy are not ported (DEFAULT_QUERY_CACHE is null in 5.2.1, so results are unchanged);
//  - the deprecated Filter overloads and the Sort-based overloads (TopFieldCollector, FieldDoc) come with the sorting classes;
//  - Java overloads search(Query,int) / search(Query,Collector) / search(Query,CollectorManager) are one method told apart at runtime.

import { IllegalArgumentException, IndexOutOfBoundsException } from "../errors.js";
import type { Document } from "../document/Document.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { IndexReaderContext } from "../index/IndexReaderContext.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { MultiFields } from "../index/MultiFields.js";
import { ReaderUtil } from "../index/ReaderUtil.js";
import type { StoredFieldVisitor } from "../index/StoredFieldVisitor.js";
import type { Term } from "../index/Term.js";
import type { TermContext } from "../index/TermContext.js";
import { lassert } from "../util/assertions.js";
import type { BytesRef } from "../util/BytesRef.js";
import { CollectionStatistics } from "./CollectionStatistics.js";
import { CollectionTerminatedException } from "./CollectionTerminatedException.js";
import type { Collector } from "./Collector.js";
import type { CollectorManager } from "./CollectorManager.js";
import type { Explanation } from "./Explanation.js";
import type { LeafCollector } from "./LeafCollector.js";
import type { Query } from "./Query.js";
import { ScoreDoc } from "./ScoreDoc.js";
import { DefaultSimilarity } from "./similarities/DefaultSimilarity.js";
import { SimScorer, SimWeight, Similarity } from "./similarities/Similarity.js";
import { TermStatistics } from "./TermStatistics.js";
import { TopDocs } from "./TopDocs.js";
import { TopScoreDocCollector } from "./TopScoreDocCollector.js";
import { FieldDoc } from "./FieldDoc.js";
import type { Sort } from "./Sort.js";
import { TopFieldCollector } from "./TopFieldCollector.js";
import type { TopFieldDocs } from "./TopDocs.js";
import { TotalHitCountCollector } from "./TotalHitCountCollector.js";
import type { Weight } from "./Weight.js";
import type { FieldInvertState } from "../index/FieldInvertState.js";
import { UnsupportedOperationException } from "../errors.js";

/**
 * Implements search over a single IndexReader.
 * <p>Applications usually need only call the inherited {@link #search(Query,int)} method.
 */
export class IndexSearcher {
  // disabled scoring (no norms, no statistics): all scores are 0
  private static readonly NON_SCORING_SIMILARITY: Similarity = new (class extends Similarity {
    computeNorm(_state: FieldInvertState): bigint {
      throw new UnsupportedOperationException("This Similarity may only be used for searching, not indexing");
    }

    computeWeight(_queryBoost: number, _collectionStats: CollectionStatistics, ..._termStats: TermStatistics[]): SimWeight {
      return new (class extends SimWeight {
        getValueForNormalization(): number {
          return 1.0;
        }

        normalize(_queryNorm: number, _topLevelBoost: number): void {}
      })();
    }

    simScorer(_weight: SimWeight, _context: LeafReaderContext): SimScorer {
      return new (class extends SimScorer {
        score(_doc: number, _freq: number): number {
          return 0.0;
        }

        computeSlopFactor(_distance: number): number {
          return 1.0;
        }

        computePayloadFactor(_doc: number, _start: number, _end: number, _payload: BytesRef | null): number {
          return 1.0;
        }
      })();
    }
  })();

  /** @internal package-private for testing */
  readonly reader: IndexReader;

  // NOTE: these members might change in incompatible ways in the next release
  protected readonly readerContext: IndexReaderContext;
  protected readonly leafContexts: readonly LeafReaderContext[];

  private static readonly defaultSimilarity: Similarity = new DefaultSimilarity();

  /** Expert: returns a default Similarity instance. In general, this method is only called to initialize searchers and writers. User code and query implementations should respect {@link IndexSearcher#getSimilarity(boolean)}. */
  static getDefaultSimilarity(): Similarity {
    return IndexSearcher.defaultSimilarity;
  }

  /** The Similarity implementation used by this searcher. */
  private similarity: Similarity = IndexSearcher.defaultSimilarity;

  /** Creates a searcher searching the provided index. */
  constructor(r: IndexReader);
  /** Creates a searcher searching the provided top-level {@link IndexReaderContext}. */
  constructor(context: IndexReaderContext);
  constructor(r: IndexReader | IndexReaderContext) {
    const context: IndexReaderContext = "getContext" in r ? (r as IndexReader).getContext() : (r as IndexReaderContext);
    lassert(() => context.isTopLevel, () => "IndexSearcher's ReaderContext must be topLevel for reader" + context.reader());
    this.reader = context.reader();
    this.readerContext = context;
    this.leafContexts = context.leaves();
  }

  /** Return the {@link IndexReader} this searches. */
  getIndexReader(): IndexReader {
    return this.reader;
  }

  /** Sugar for <code>.getIndexReader().document(docID)</code> */
  doc(docID: number): Document;
  /** Sugar for <code>.getIndexReader().document(docID, fieldVisitor)</code> */
  doc(docID: number, fieldVisitor: StoredFieldVisitor): void;
  /** Sugar for <code>.getIndexReader().document(docID, fieldsToLoad)</code> */
  doc(docID: number, fieldsToLoad: Set<string>): Document;
  doc(docID: number, arg?: StoredFieldVisitor | Set<string>): Document | void {
    if (arg === undefined) return this.reader.document(docID);
    if (arg instanceof Set) return this.reader.document(docID, arg);
    this.reader.document(docID, arg);
  }

  /** Expert: Set the Similarity implementation used by this IndexSearcher. */
  setSimilarity(similarity: Similarity): void {
    this.similarity = similarity;
  }

  getSimilarity(needsScores: boolean): Similarity {
    return needsScores ? this.similarity : IndexSearcher.NON_SCORING_SIMILARITY;
  }

  /** Count how many documents match the given query. */
  count(query: Query): number {
    const collectorManager: CollectorManager<TotalHitCountCollector, number> = {
      newCollector: () => new TotalHitCountCollector(),
      reduce: (collectors) => {
        let total = 0;
        for (const collector of collectors) {
          total = (total + collector.getTotalHits()) | 0;
        }
        return total;
      },
    };
    return this.searchManager(query, collectorManager);
  }

  /** Finds the top <code>n</code> hits for <code>query</code> where all results are after a previous result (<code>after</code>). */
  searchAfter(after: ScoreDoc | null, query: Query, numHits: number): TopDocs;
  /** Finds the top <code>n</code> hits for <code>query</code>, sorting by <code>sort</code>, where all results are after a previous result (<code>after</code>, a {@link FieldDoc}). */
  searchAfter(after: ScoreDoc | null, query: Query, numHits: number, sort: Sort, doDocScores?: boolean, doMaxScore?: boolean): TopFieldDocs;
  searchAfter(after: ScoreDoc | null, query: Query, numHits: number, sort?: Sort, doDocScores = false, doMaxScore = false): TopDocs {
    if (sort !== undefined) {
      if (after !== null && !(after instanceof FieldDoc)) {
        throw new IllegalArgumentException("after must be a FieldDoc; got " + after);
      }
      return this.searchAfterSorted(after as FieldDoc | null, query, numHits, sort, doDocScores, doMaxScore);
    }
    const limit = Math.max(1, this.reader.maxDoc());
    if (after !== null && after.doc >= limit) {
      throw new IllegalArgumentException("after.doc exceeds the number of documents in the reader: after.doc=" + after.doc + " limit=" + limit);
    }
    numHits = Math.min(numHits, limit);

    const cappedNumHits = Math.min(numHits, limit);

    const manager: CollectorManager<TopScoreDocCollector, TopDocs> = {
      newCollector: () => TopScoreDocCollector.create(cappedNumHits, after),
      reduce: (collectors) => {
        const topDocs: TopDocs[] = [];
        for (const collector of collectors) {
          topDocs.push(collector.topDocs());
        }
        return TopDocs.merge(cappedNumHits, topDocs);
      },
    };

    return this.searchManager(query, manager);
  }

  private searchAfterSorted(after: FieldDoc | null, query: Query, numHits: number, sort: Sort, doDocScores: boolean, doMaxScore: boolean): TopFieldDocs {
    const limit = Math.max(1, this.reader.maxDoc());
    if (after !== null && after.doc >= limit) {
      throw new IllegalArgumentException("after.doc exceeds the number of documents in the reader: after.doc=" + after.doc + " limit=" + limit);
    }
    const cappedNumHits = Math.min(numHits, limit);

    const manager: CollectorManager<TopFieldCollector, TopFieldDocs> = {
      newCollector: () => {
        const fillFields = true;
        return TopFieldCollector.create(sort, cappedNumHits, after, fillFields, doDocScores, doMaxScore);
      },
      reduce: (collectors) => {
        const topDocs: TopFieldDocs[] = [];
        for (const collector of collectors) {
          topDocs.push(collector.topDocs());
        }
        return TopDocs.merge(sort, cappedNumHits, topDocs);
      },
    };

    return this.searchManager(query, manager);
  }

  /** Finds the top <code>n</code> hits for <code>query</code>, sorting by the criteria in <code>sort</code>. */
  search(query: Query, n: number, sort: Sort, doDocScores?: boolean, doMaxScore?: boolean): TopFieldDocs;
  /** Finds the top <code>n</code> hits for <code>query</code>. */
  search(query: Query, n: number): TopDocs;
  /** Lower-level search API. {@link LeafCollector#collect(int)} is called for every matching document. */
  search(query: Query, results: Collector): void;
  /** Lower-level search API: search all leaves with collectors created by the manager and reduce them. */
  search<C extends Collector, T>(query: Query, collectorManager: CollectorManager<C, T>): T;
  search(query: Query, arg: number | Collector | CollectorManager<Collector, unknown>, sort?: Sort, doDocScores = false, doMaxScore = false): unknown {
    if (typeof arg === "number") {
      if (sort !== undefined) return this.searchAfter(null, query, arg, sort, doDocScores, doMaxScore);
      return this.searchAfter(null, query, arg);
    }
    if ("newCollector" in arg) {
      return this.searchManager(query, arg as CollectorManager<Collector, unknown>);
    }
    this.searchLeaves(this.leafContexts, this.createNormalizedWeight(query, arg.needsScores()), arg);
    return undefined;
  }

  private searchManager<C extends Collector, T>(query: Query, collectorManager: CollectorManager<C, T>): T {
    const collector = collectorManager.newCollector();
    this.search(query, collector);
    return collectorManager.reduce([collector]);
  }

  /**
   * Lower-level search API. Search all leaves using the given {@link Collector}. In contrast to
   * {@link #search(Query, Collector)}, this method will not wrap the collector with timeout and
   * early termination logic. (named "search" in Java)
   */
  protected searchLeaves(leaves: readonly LeafReaderContext[], weight: Weight, collector: Collector): void {
    // TODO: should we make this threaded...?  the Collector could be sync'd?
    // always use single thread:
    for (const ctx of leaves) {
      // search each subreader
      let leafCollector: LeafCollector;
      try {
        leafCollector = collector.getLeafCollector(ctx);
      } catch (e) {
        if (e instanceof CollectionTerminatedException) {
          // there is no doc of interest in this reader context
          // continue with the following leaf
          continue;
        }
        throw e;
      }
      const scorer = weight.bulkScorer(ctx, ctx.reader().getLiveDocs());
      if (scorer !== null) {
        try {
          scorer.score(leafCollector);
        } catch (e) {
          if (!(e instanceof CollectionTerminatedException)) throw e;
          // collection was terminated prematurely
          // continue with the following leaf
        }
      }
    }
  }

  /** Expert: called to re-write queries into primitive queries. */
  rewrite(original: Query): Query {
    let query = original;
    for (let rewrittenQuery = query.rewrite(this.reader); rewrittenQuery !== query; rewrittenQuery = query.rewrite(this.reader)) {
      query = rewrittenQuery;
    }
    return query;
  }

  /** Returns an Explanation that describes how <code>doc</code> scored against <code>query</code>. */
  explain(query: Query, doc: number): Explanation;
  explain(weight: Weight, doc: number): Explanation;
  explain(a: Query | Weight, doc: number): Explanation {
    const weight = "createWeight" in a ? this.createNormalizedWeight(a as Query, true) : (a as Weight);
    const n = ReaderUtil.subIndex(doc, this.leafContexts);
    if (n < 0 || n >= this.leafContexts.length) {
      // java.util.List.get
      throw new IndexOutOfBoundsException("Index " + n + " out of bounds for length " + this.leafContexts.length);
    }
    const ctx = this.leafContexts[n]!;
    const deBasedDoc = doc - ctx.docBase;
    return weight.explain(ctx, deBasedDoc);
  }

  /** Creates a normalized weight for a top-level {@link Query}. The query is rewritten by this method and {@link Query#createWeight} called, afterwards the {@link Weight} is normalized. */
  createNormalizedWeight(query: Query, needsScores: boolean): Weight {
    query = this.rewrite(query);
    const weight = this.createWeight(query, needsScores);
    const v = weight.getValueForNormalization();
    let norm = this.getSimilarity(needsScores).queryNorm(v);
    if (!Number.isFinite(norm) || Number.isNaN(norm)) {
      norm = 1.0;
    }
    weight.normalize(norm, 1.0);
    return weight;
  }

  /** Creates a {@link Weight} for the given query, potentially adding caching if possible and configured. */
  createWeight(query: Query, needsScores: boolean): Weight {
    return query.createWeight(this, needsScores);
  }

  /** Returns this searchers the top-level {@link IndexReaderContext}. */
  getTopReaderContext(): IndexReaderContext {
    return this.readerContext;
  }

  toString(): string {
    return "IndexSearcher(" + this.reader + "; executor=null)";
  }

  /** Returns {@link TermStatistics} for a term. */
  termStatistics(term: Term, context: TermContext): TermStatistics {
    return new TermStatistics(term.bytes(), context.docFreq(), context.totalTermFreq());
  }

  /** Returns {@link CollectionStatistics} for a field. */
  collectionStatistics(field: string): CollectionStatistics {
    let docCount: number;
    let sumTotalTermFreq: number;
    let sumDocFreq: number;

    lassert(() => field !== null);

    const terms = MultiFields.getTerms(this.reader, field);
    if (terms === null) {
      docCount = 0;
      sumTotalTermFreq = 0;
      sumDocFreq = 0;
    } else {
      docCount = terms.getDocCount();
      sumTotalTermFreq = terms.getSumTotalTermFreq();
      sumDocFreq = terms.getSumDocFreq();
    }
    return new CollectionStatistics(field, this.reader.maxDoc(), docCount, sumTotalTermFreq, sumDocFreq);
  }
}

