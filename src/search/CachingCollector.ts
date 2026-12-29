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

// Port of org.apache.lucene.search.CachingCollector (Lucene 5.2.1).
// Deviations: the non-static inner leaf-collector classes reach the outer `cached` flag through the owner collector's
// (internal) setNotCached(); int[]/float[] caches are plain arrays (Float values are already float-rounded by the scorer);
// the Java overloads create(Collector, boolean, double maxRAMMB) / create(Collector, boolean, int maxDocsToCache) cannot be told apart
// in JS: create() is the maxRAMMB variant, createDocs() the maxDocsToCache one.

import { IllegalStateException, UnsupportedOperationException } from "../errors.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { ArrayUtil } from "../util/ArrayUtil.js";
import { lassert } from "../util/assertions.js";
import { RamUsageEstimator } from "../util/RamUsageEstimator.js";
import type { Collector } from "./Collector.js";
import { FilterCollector } from "./FilterCollector.js";
import { FilterLeafCollector } from "./FilterLeafCollector.js";
import type { LeafCollector } from "./LeafCollector.js";
import { Scorer } from "./Scorer.js";
import { SimpleCollector } from "./SimpleCollector.js";
import type { Weight } from "./Weight.js";

const INITIAL_ARRAY_SIZE = 128;

class CachedScorer extends Scorer {
  doc = 0;
  score_ = 0;

  constructor() {
    super(null as unknown as Weight);
  }

  score(): number {
    return this.score_;
  }

  advance(_target: number): number {
    throw new UnsupportedOperationException();
  }

  docID(): number {
    return this.doc;
  }

  freq(): number {
    throw new UnsupportedOperationException();
  }

  nextDoc(): number {
    throw new UnsupportedOperationException();
  }

  cost(): number {
    return 1;
  }
}

/** Caches the results of a single collection (see {@link #replay}). */
export abstract class CachingCollector extends FilterCollector {
  private cached: boolean;

  protected constructor(in_: Collector) {
    super(in_);
    this.cached = true;
  }

  /** @internal called by the leaf collectors when the cache overflowed */
  setNotCached(): void {
    this.cached = false;
  }

  /** Creates a {@link CachingCollector} which does not wrap another collector. The cached documents and scores can later be {@link #replay(Collector) replayed}. */
  static create(cacheScores: boolean, maxRAMMB: number): CachingCollector;
  /** Create a new {@link CachingCollector} that wraps the given collector and caches documents and scores up to the specified RAM threshold. */
  static create(other: Collector, cacheScores: boolean, maxRAMMB: number): CachingCollector;
  static create(a: boolean | Collector, b: boolean | number, c?: number): CachingCollector {
    if (typeof a === "boolean") {
      const other = new (class extends SimpleCollector {
        collect(_doc: number): void {}
        needsScores(): boolean {
          return true;
        }
      })();
      return CachingCollector.create(other, a, b as number);
    }
    const cacheScores = b as boolean;
    return CachingCollector.createWithMax(a, cacheScores, c as number);
  }

  private static createWithMax(other: Collector, cacheScores: boolean, maxRAMMB: number): CachingCollector {
    // The overload create(other, cacheScores, int maxDocsToCache) is distinguished in Java by the static type: here,
    // createDocs() is the integer variant.
    let bytesPerDoc = RamUsageEstimator.NUM_BYTES_INT;
    if (cacheScores) {
      bytesPerDoc += RamUsageEstimator.NUM_BYTES_FLOAT;
    }
    const maxDocsToCache = Math.trunc((maxRAMMB * 1024 * 1024) / bytesPerDoc);
    return CachingCollector.createDocs(other, cacheScores, maxDocsToCache);
  }

  /** Create a new {@link CachingCollector} that wraps the given collector and caches documents and scores up to the specified max docs threshold (the Java overload taking an int). */
  static createDocs(other: Collector, cacheScores: boolean, maxDocsToCache: number): CachingCollector {
    return cacheScores ? new ScoreCachingCollector(other, maxDocsToCache) : new NoScoreCachingCollector(other, maxDocsToCache);
  }

  /** Return true is this collector is able to replay collection. */
  isCached(): boolean {
    return this.cached;
  }

  /** Replays the cached doc IDs (and scores) to the given Collector. If this instance does not cache scores, then Scorer is not set on <code>other.setScorer</code>, as well as scores are not replayed. */
  abstract replay(other: Collector): void;
}

class NoScoreCachingLeafCollector extends FilterLeafCollector {
  readonly maxDocsToCache: number;
  docs: number[] | null;
  docCount: number;
  protected readonly owner: CachingCollector;

  constructor(owner: CachingCollector, in_: LeafCollector, maxDocsToCache: number) {
    super(in_);
    this.owner = owner;
    this.maxDocsToCache = maxDocsToCache;
    this.docs = new Array<number>(Math.min(maxDocsToCache, INITIAL_ARRAY_SIZE)).fill(0);
    this.docCount = 0;
  }

  protected grow(newLen: number): void {
    const old = this.docs!;
    const nd = new Array<number>(newLen).fill(0);
    for (let i = 0; i < Math.min(old.length, newLen); i++) nd[i] = old[i]!;
    this.docs = nd;
  }

  protected invalidate(): void {
    this.docs = null;
    this.docCount = -1;
    this.owner.setNotCached();
  }

  protected buffer(doc: number): void {
    this.docs![this.docCount] = doc;
  }

  override collect(doc: number): void {
    if (this.docs !== null) {
      // Only cache if there is room
      if (this.docCount >= this.docs.length) {
        if (this.docCount >= this.maxDocsToCache) {
          this.invalidate();
        } else {
          const newLen = Math.min(ArrayUtil.oversize(this.docCount + 1, RamUsageEstimator.NUM_BYTES_INT), this.maxDocsToCache);
          this.grow(newLen);
        }
      }
      if (this.docs !== null) {
        this.buffer(doc);
        ++this.docCount;
      }
    }
    super.collect(doc);
  }

  hasCache(): boolean {
    return this.docs !== null;
  }

  cachedDocs(): number[] | null {
    return this.docs === null ? null : this.docs.slice(0, this.docCount);
  }
}

class ScoreCachingLeafCollector extends NoScoreCachingLeafCollector {
  private scorer: Scorer | null = null;
  scores: number[] | null;

  constructor(owner: CachingCollector, in_: LeafCollector, maxDocsToCache: number) {
    super(owner, in_, maxDocsToCache);
    this.scores = new Array<number>(this.docs!.length).fill(0);
  }

  override setScorer(scorer: Scorer): void {
    this.scorer = scorer;
    super.setScorer(scorer);
  }

  protected override grow(newLen: number): void {
    super.grow(newLen);
    const old = this.scores!;
    const ns = new Array<number>(newLen).fill(0);
    for (let i = 0; i < Math.min(old.length, newLen); i++) ns[i] = old[i]!;
    this.scores = ns;
  }

  protected override invalidate(): void {
    super.invalidate();
    this.scores = null;
  }

  protected override buffer(doc: number): void {
    super.buffer(doc);
    this.scores![this.docCount] = this.scorer!.score();
  }

  cachedScores(): number[] | null {
    return this.docs === null ? null : this.scores!.slice(0, this.docCount);
  }
}

class NoScoreCachingCollector extends CachingCollector {
  contexts: LeafReaderContext[] | null;
  docs: Array<number[] | null> | null;
  maxDocsToCache: number;
  lastCollector: NoScoreCachingLeafCollector | null = null;

  constructor(in_: Collector, maxDocsToCache: number) {
    super(in_);
    this.maxDocsToCache = maxDocsToCache;
    this.contexts = [];
    this.docs = [];
  }

  protected wrap(in_: LeafCollector, maxDocsToCache: number): NoScoreCachingLeafCollector {
    return new NoScoreCachingLeafCollector(this, in_, maxDocsToCache);
  }

  override getLeafCollector(context: LeafReaderContext): LeafCollector {
    this.postCollection();
    const in_ = this.in_.getLeafCollector(context);
    if (this.contexts !== null) {
      this.contexts.push(context);
    }
    if (this.maxDocsToCache >= 0) {
      return (this.lastCollector = this.wrap(in_, this.maxDocsToCache));
    } else {
      return in_;
    }
  }

  protected invalidate(): void {
    this.maxDocsToCache = -1;
    this.contexts = null;
    this.docs = null;
  }

  protected postCollect(collector: NoScoreCachingLeafCollector): void {
    const docs = collector.cachedDocs()!;
    this.maxDocsToCache -= docs.length;
    this.docs!.push(docs);
  }

  private postCollection(): void {
    if (this.lastCollector !== null) {
      if (!this.lastCollector.hasCache()) {
        this.invalidate();
      } else {
        this.postCollect(this.lastCollector);
      }
      this.lastCollector = null;
    }
  }

  protected collectCached(collector: LeafCollector, i: number): void {
    const docs = this.docs![i]!;
    for (const doc of docs) {
      collector.collect(doc);
    }
  }

  replay(other: Collector): void {
    this.postCollection();
    if (!this.isCached()) {
      throw new IllegalStateException("cannot replay: cache was cleared because too much RAM was required");
    }
    lassert(() => this.docs!.length === this.contexts!.length);
    for (let i = 0; i < this.contexts!.length; ++i) {
      const context = this.contexts![i]!;
      const collector = other.getLeafCollector(context);
      this.collectCached(collector, i);
    }
  }
}

class ScoreCachingCollector extends NoScoreCachingCollector {
  scores: Array<number[] | null>;

  constructor(in_: Collector, maxDocsToCache: number) {
    super(in_, maxDocsToCache);
    this.scores = [];
  }

  protected override wrap(in_: LeafCollector, maxDocsToCache: number): NoScoreCachingLeafCollector {
    return new ScoreCachingLeafCollector(this, in_, maxDocsToCache);
  }

  protected override postCollect(collector: NoScoreCachingLeafCollector): void {
    const coll = collector as ScoreCachingLeafCollector;
    super.postCollect(coll);
    this.scores.push(coll.cachedScores());
  }

  protected override collectCached(collector: LeafCollector, i: number): void {
    const docs = this.docs![i]!;
    const scores = this.scores[i]!;
    lassert(() => docs.length === scores.length);
    const scorer = new CachedScorer();
    collector.setScorer(scorer);
    for (let j = 0; j < docs.length; ++j) {
      scorer.doc = docs[j]!;
      scorer.score_ = scores[j]!;
      collector.collect(scorer.doc);
    }
  }
}
