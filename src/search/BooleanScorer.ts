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

// Port of org.apache.lucene.search.BooleanScorer (Lucene 5.2.1). Java floats are rounded with Math.fround.
// Deviation: the Java long[] bit set 'matching' (64 longs) is a 64-int Int32Array here; bits are visited in the same
// (increasing) order.

import { IllegalArgumentException, IndexOutOfBoundsException } from "../errors.js";
import { lassert } from "../util/assertions.js";
import { PriorityQueue } from "../util/PriorityQueue.js";
import type { BooleanWeight } from "./BooleanWeight.js";
import { BulkScorer } from "./BulkScorer.js";
import { FakeScorer } from "./FakeScorer.js";
import type { LeafCollector } from "./LeafCollector.js";
import type { Scorer } from "./Scorer.js";

/** BulkScorer wrapper that runs a sub scorer without scoring (the collector sees a FakeScorer). */
class DisableScoringBulkScorer extends BulkScorer {
  private readonly scorer: BulkScorer;

  constructor(scorer: BulkScorer) {
    super();
    this.scorer = scorer;
  }

  protected scoreRange(collector: LeafCollector, min: number, max: number): number {
    const fake = new FakeScorer();
    const noScoreCollector: LeafCollector = {
      setScorer(_scorer: Scorer): void {
        collector.setScorer(fake);
      },
      collect(doc: number): void {
        fake.doc = doc;
        collector.collect(doc);
      },
    };
    return this.scorer.score(noScoreCollector, min, max);
  }

  cost(): number {
    return this.scorer.cost();
  }
}

class Bucket {
  score = 0; // double
  freq = 0;
}

class BulkScorerAndDoc {
  readonly scorer: BulkScorer;
  readonly cost: number;
  next: number;
  private readonly orCollector: LeafCollector;

  constructor(scorer: BulkScorer, orCollector: LeafCollector) {
    this.scorer = scorer;
    this.cost = scorer.cost();
    this.next = -1;
    this.orCollector = orCollector;
  }

  advance(min: number): void {
    this.score(min, min);
  }

  score(min: number, max: number): void {
    this.next = this.scorer.score(this.orCollector, min, max);
  }
}

class CostQueue extends PriorityQueue<BulkScorer> {
  protected lessThan(a: BulkScorer, b: BulkScorer): boolean {
    return a.cost() > b.cost();
  }
}

class HeadPriorityQueue extends PriorityQueue<BulkScorerAndDoc> {
  protected lessThan(a: BulkScorerAndDoc, b: BulkScorerAndDoc): boolean {
    return a.next < b.next;
  }
}

class TailPriorityQueue extends PriorityQueue<BulkScorerAndDoc> {
  protected lessThan(a: BulkScorerAndDoc, b: BulkScorerAndDoc): boolean {
    return a.cost < b.cost;
  }

  get(i: number): BulkScorerAndDoc {
    if (i < 0 || i >= this.size()) {
      throw new IndexOutOfBoundsException();
    }
    return this.getHeapArray()[1 + i]!;
  }
}

/** BulkScorer that is used for pure disjunctions and disjunctions that have low values of minShouldMatch. */
export class BooleanScorer extends BulkScorer {
  static readonly SHIFT = 11;
  static readonly SIZE = 1 << BooleanScorer.SHIFT;
  static readonly MASK = BooleanScorer.SIZE - 1;
  static readonly SET_SIZE = 1 << (BooleanScorer.SHIFT - 6);
  static readonly SET_MASK = BooleanScorer.SET_SIZE - 1;

  private static costOf(scorers: readonly BulkScorer[], minShouldMatch: number): number {
    const pq = new CostQueue(scorers.length - minShouldMatch + 1);
    for (const scorer of scorers) {
      pq.insertWithOverflow(scorer);
    }
    let cost = 0;
    for (let scorer = pq.pop(); scorer !== null; scorer = pq.pop()) {
      cost += scorer.cost();
    }
    return cost;
  }

  readonly buckets: Bucket[] = new Array<Bucket>(BooleanScorer.SIZE);
  // This is basically an inlined FixedBitSet... seems to help with bound checks
  readonly matching = new Int32Array(BooleanScorer.SIZE >>> 5);

  readonly coordFactors: Float32Array;
  // Index of the BulkScorer in the head/tail
  readonly leads: BulkScorerAndDoc[];
  readonly head: HeadPriorityQueue;
  readonly tail: TailPriorityQueue;
  readonly fakeScorer = new FakeScorer();
  readonly minShouldMatch: number;
  readonly cost_: number;

  readonly orCollector: LeafCollector;

  constructor(
    weight: BooleanWeight,
    disableCoord: boolean,
    maxCoord: number,
    scorers: readonly BulkScorer[],
    minShouldMatch: number,
    needsScores: boolean,
  ) {
    super();
    if (minShouldMatch < 1 || minShouldMatch > scorers.length) {
      throw new IllegalArgumentException("minShouldMatch should be within 1..num_scorers. Got " + minShouldMatch);
    }
    const buckets = this.buckets;
    for (let i = 0; i < buckets.length; i++) {
      buckets[i] = new Bucket();
    }
    const matching = this.matching;
    let curScorer: Scorer | null = null;
    this.orCollector = {
      setScorer: (scorer: Scorer): void => {
        curScorer = scorer;
      },
      collect: (doc: number): void => {
        const i = doc & BooleanScorer.MASK;
        matching[i >>> 5] = matching[i >>> 5]! | (1 << (i & 31));
        const bucket = buckets[i]!;
        bucket.freq++;
        bucket.score += curScorer!.score();
      },
    };
    this.leads = new Array<BulkScorerAndDoc>(scorers.length);
    this.head = new HeadPriorityQueue(scorers.length - minShouldMatch + 1);
    this.tail = new TailPriorityQueue(minShouldMatch - 1);
    this.minShouldMatch = minShouldMatch;
    for (let scorer of scorers) {
      if (needsScores === false) {
        // OrCollector calls score() all the time so we have to explicitly disable scoring in order to avoid decoding
        // useless norms
        scorer = new DisableScoringBulkScorer(scorer);
      }
      const evicted = this.tail.insertWithOverflow(new BulkScorerAndDoc(scorer, this.orCollector));
      if (evicted !== null) {
        this.head.add(evicted);
      }
    }
    this.cost_ = BooleanScorer.costOf(scorers, minShouldMatch);
    this.coordFactors = new Float32Array(scorers.length + 1);
    for (let i = 0; i < this.coordFactors.length; i++) {
      this.coordFactors[i] = disableCoord ? 1.0 : weight.coord(i, maxCoord);
    }
  }

  cost(): number {
    return this.cost_;
  }

  private scoreDocument(collector: LeafCollector, base: number, i: number): void {
    const fakeScorer = this.fakeScorer;
    const bucket = this.buckets[i]!;
    if (bucket.freq >= this.minShouldMatch) {
      fakeScorer.freq_ = bucket.freq;
      fakeScorer.score_ = Math.fround(Math.fround(bucket.score) * this.coordFactors[bucket.freq]!);
      const doc = base | i;
      fakeScorer.doc = doc;
      collector.collect(doc);
    }
    bucket.freq = 0;
    bucket.score = 0;
  }

  private scoreMatches(collector: LeafCollector, base: number): void {
    const matching = this.matching;
    for (let idx = 0; idx < matching.length; idx++) {
      let bits = matching[idx]!;
      while (bits !== 0) {
        const ntz = 31 - Math.clz32(bits & -bits); // Long.numberOfTrailingZeros
        const doc = (idx << 5) | ntz;
        this.scoreDocument(collector, base, doc);
        bits ^= 1 << ntz; // clear the lowest set bit
      }
    }
  }

  private scoreWindowLeads(
    collector: LeafCollector,
    base: number,
    min: number,
    max: number,
    scorers: BulkScorerAndDoc[],
    numScorers: number,
  ): void {
    for (let i = 0; i < numScorers; ++i) {
      const scorer = scorers[i]!;
      lassert(() => scorer.next < max);
      scorer.score(min, max);
    }
    this.scoreMatches(collector, base);
    this.matching.fill(0);
  }

  private advanceHead(min: number): BulkScorerAndDoc {
    lassert(() => this.tail.size() === this.minShouldMatch - 1);
    const head = this.head;
    const tail = this.tail;
    let headTop = head.top()!;
    let tailTop = tail.top();
    while (headTop.next < min) {
      if (tailTop === null || headTop.cost <= tailTop.cost) {
        headTop.advance(min);
        headTop = head.updateTop()!;
      } else {
        // swap the top of head and tail
        const previousHeadTop = headTop;
        tailTop.advance(min);
        headTop = head.updateTop(tailTop)!;
        tailTop = tail.updateTop(previousHeadTop);
      }
    }
    return headTop;
  }

  private scoreWindow(collector: LeafCollector, windowBase: number, windowMin: number, windowMax: number): void {
    // Move 'lead' scorers into leads, then try to promote tail scorers to match minShouldMatch
    const leads = this.leads;
    const head = this.head;
    const tail = this.tail;
    leads[0] = head.pop()!;
    let maxFreq = 1;
    while (head.size() > 0 && head.top()!.next < windowMax) {
      leads[maxFreq++] = head.pop()!;
    }
    while (maxFreq < this.minShouldMatch && maxFreq + tail.size() >= this.minShouldMatch) {
      // a match is still possible
      const candidate = tail.pop()!;
      candidate.advance(windowMin);
      if (candidate.next < windowMax) {
        leads[maxFreq++] = candidate;
      } else {
        head.add(candidate);
      }
    }

    if (maxFreq >= this.minShouldMatch) {
      // There might be matches in other scorers from the tail too
      for (let i = 0; i < tail.size(); ++i) {
        leads[maxFreq++] = tail.get(i);
      }
      tail.clear();

      this.scoreWindowLeads(collector, windowBase, windowMin, windowMax, leads, maxFreq);
    }

    // Push back scorers into head and tail
    for (let i = 0; i < maxFreq; ++i) {
      const evicted = head.insertWithOverflow(leads[i]!);
      if (evicted !== null) {
        tail.add(evicted);
      }
    }
  }

  protected scoreRange(collector: LeafCollector, min: number, max: number): number {
    this.fakeScorer.doc = -1;
    collector.setScorer(this.fakeScorer);

    let top = this.advanceHead(min);
    while (top.next < max) {
      // find the window that the next match belongs to
      const windowBase = top.next & ~BooleanScorer.MASK;
      const windowMin = Math.max(min, windowBase);
      const windowMax = Math.min(max, windowBase + BooleanScorer.SIZE);
      this.scoreWindow(collector, windowBase, windowMin, windowMax);
      top = this.head.top()!;
    }

    return top.next;
  }
}
