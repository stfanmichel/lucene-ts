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

// Port of org.apache.lucene.search.MinShouldMatchSumScorer (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { IllegalArgumentException } from "../errors.js";
import { lassert } from "../util/assertions.js";
import { PriorityQueue } from "../util/PriorityQueue.js";
import { DisiPriorityQueue } from "./DisiPriorityQueue.js";
import { DisiWrapper } from "./DisiWrapper.js";
import { ChildScorer, Scorer } from "./Scorer.js";
import type { Weight } from "./Weight.js";

class CostQueue<T extends { cost(): number }> extends PriorityQueue<T> {
  protected lessThan(a: T, b: T): boolean {
    return a.cost() > b.cost();
  }
}

/**
 * A {@link Scorer} for {@link BooleanQuery} when {@link BooleanQuery#setMinimumNumberShouldMatch(int) minShouldMatch}
 * is between 2 and the total number of clauses.
 * <p>This implementation keeps sub scorers in 3 different places: lead, head and tail.
 */
export class MinShouldMatchSumScorer extends Scorer {
  /** Estimate the cost of a disjunction with minShouldMatch: sum of the n - minShouldMatch + 1 least costly clauses. */
  static costOf<T extends { cost(): number }>(scorers: readonly T[], minShouldMatch: number): number {
    const pq = new CostQueue<T>(scorers.length - minShouldMatch + 1);
    for (const scorer of scorers) {
      pq.insertWithOverflow(scorer);
    }
    let cost = 0;
    for (let scorer = pq.pop(); scorer !== null; scorer = pq.pop()) {
      cost += scorer.cost();
    }
    return cost;
  }

  /** @internal package-private in Java */
  readonly minShouldMatch: number;
  /** @internal package-private in Java */
  readonly coord: ArrayLike<number>;

  // list of scorers which 'lead' the iteration and are currently positioned on 'doc'
  lead: DisiWrapper<Scorer> | null = null;
  doc: number; // current doc ID of the leads
  freq_ = 0; // number of scorers on the desired doc ID

  // priority queue of scorers that are too advanced compared to the current doc, ordered by doc ID
  readonly head: DisiPriorityQueue<Scorer>;

  // priority queue of scorers which are behind the current doc, ordered by cost
  readonly tail: Array<DisiWrapper<Scorer>>;
  tailSize = 0;

  readonly childScorers: readonly ChildScorer[];
  readonly cost_: number;

  constructor(weight: Weight, scorers: readonly Scorer[], minShouldMatch: number, coord: ArrayLike<number>) {
    super(weight);
    if (minShouldMatch > scorers.length) {
      throw new IllegalArgumentException("minShouldMatch should be <= the number of scorers");
    }
    if (minShouldMatch < 1) {
      throw new IllegalArgumentException("minShouldMatch should be >= 1");
    }

    this.minShouldMatch = minShouldMatch;
    this.coord = coord;
    this.doc = -1;

    this.head = new DisiPriorityQueue<Scorer>(scorers.length - minShouldMatch + 1);
    this.tail = new Array<DisiWrapper<Scorer>>(minShouldMatch - 1);

    for (const scorer of scorers) {
      this.addLead(new DisiWrapper<Scorer>(scorer));
    }

    const children: ChildScorer[] = [];
    for (const scorer of scorers) {
      children.push(new ChildScorer(scorer, "SHOULD"));
    }
    this.childScorers = children;
    this.cost_ = MinShouldMatchSumScorer.costOf(scorers, minShouldMatch);
  }

  cost(): number {
    return this.cost_;
  }

  override getChildren(): readonly ChildScorer[] {
    return this.childScorers;
  }

  nextDoc(): number {
    // We are moving to the next doc ID, so scorers in 'lead' need to go in 'tail'. If there is not enough space in
    // 'tail', then we take the least-costly scorers and advance them.
    for (let s = this.lead; s !== null; s = s.next) {
      const evicted = this.insertTailWithOverFlow(s);
      if (evicted !== null) {
        if (evicted.doc === this.doc) {
          evicted.doc = evicted.iterator.nextDoc();
        } else {
          evicted.doc = evicted.iterator.advance(this.doc + 1);
        }
        this.head.add(evicted);
      }
    }

    this.setDocAndFreq();
    return this.doNext();
  }

  advance(target: number): number {
    // Same logic as in nextDoc
    for (let s = this.lead; s !== null; s = s.next) {
      const evicted = this.insertTailWithOverFlow(s);
      if (evicted !== null) {
        evicted.doc = evicted.iterator.advance(target);
        this.head.add(evicted);
      }
    }

    // But this time there might also be scorers in 'head' behind the desired target so we need to do the same thing
    // that we did on 'lead' on 'head'
    let headTop = this.head.top();
    while (headTop.doc < target) {
      const evicted = this.insertTailWithOverFlow(headTop)!;
      // We know that the tail is full since it contains at most minShouldMatch - 1 entries and we just moved at
      // least minShouldMatch entries to it, so evicted is not null
      evicted.doc = evicted.iterator.advance(target);
      headTop = this.head.updateTop(evicted);
    }

    this.setDocAndFreq();
    return this.doNext();
  }

  private addLead(lead: DisiWrapper<Scorer>): void {
    lead.next = this.lead;
    this.lead = lead;
    this.freq_ += 1;
  }

  private pushBackLeads(): void {
    for (let s = this.lead; s !== null; s = s.next) {
      this.addTail(s);
    }
  }

  private advanceTailTop(top: DisiWrapper<Scorer>): void {
    top.doc = top.iterator.advance(this.doc);
    if (top.doc === this.doc) {
      this.addLead(top);
    } else {
      this.head.add(top);
    }
  }

  private advanceTail(): void {
    const top = this.popTail();
    this.advanceTailTop(top);
  }

  /** Reinitializes head, freq and doc from 'head' */
  private setDocAndFreq(): void {
    lassert(() => this.head.size() > 0);

    // The top of `head` defines the next potential match; pop all documents which are on this doc
    this.lead = this.head.pop();
    this.lead.next = null;
    this.freq_ = 1;
    this.doc = this.lead.doc;
    while (this.head.size() > 0 && this.head.top().doc === this.doc) {
      this.addLead(this.head.pop());
    }
  }

  /** Advance tail to the lead until there is a match. */
  private doNext(): number {
    while (this.freq_ < this.minShouldMatch) {
      lassert(() => this.freq_ > 0);
      if (this.freq_ + this.tailSize >= this.minShouldMatch) {
        // a match on doc is still possible, try to advance scorers from the tail
        this.advanceTail();
      } else {
        // no match on doc is possible anymore, move to the next potential match
        this.pushBackLeads();
        this.setDocAndFreq();
      }
    }
    return this.doc;
  }

  /** Advance all entries from the tail to know about all matches on the current doc. */
  private updateFreq(): void {
    lassert(() => this.freq_ >= this.minShouldMatch);
    // we return the next doc when there are minShouldMatch matching clauses but some clauses are not positioned
    // yet; advance them
    for (let i = this.tailSize - 1; i >= 0; --i) {
      this.advanceTailTop(this.tail[i]!);
    }
    this.tailSize = 0;
  }

  freq(): number {
    this.updateFreq();
    return this.freq_;
  }

  score(): number {
    // we need to know about all matches
    this.updateFreq();
    let score = 0; // double
    for (let s = this.lead; s !== null; s = s.next) {
      score += s.iterator.score();
    }
    return Math.fround(this.coord[this.freq_]! * Math.fround(score));
  }

  docID(): number {
    lassert(() => this.doc === this.lead!.doc);
    return this.doc;
  }

  /** Insert an entry in 'tail' and evict the least-costly scorer if full. */
  private insertTailWithOverFlow(s: DisiWrapper<Scorer>): DisiWrapper<Scorer> | null {
    if (this.tailSize < this.tail.length) {
      this.addTail(s);
      return null;
    } else if (this.tail.length >= 1) {
      const top = this.tail[0]!;
      if (top.cost < s.cost) {
        this.tail[0] = s;
        MinShouldMatchSumScorer.downHeapCost(this.tail, this.tailSize);
        return top;
      }
    }
    return s;
  }

  /** Add an entry to 'tail'. Fails if over capacity. */
  private addTail(s: DisiWrapper<Scorer>): void {
    this.tail[this.tailSize] = s;
    MinShouldMatchSumScorer.upHeapCost(this.tail, this.tailSize);
    this.tailSize += 1;
  }

  /** Pop the least-costly scorer from 'tail'. */
  private popTail(): DisiWrapper<Scorer> {
    lassert(() => this.tailSize > 0);
    const result = this.tail[0]!;
    this.tail[0] = this.tail[--this.tailSize]!;
    MinShouldMatchSumScorer.downHeapCost(this.tail, this.tailSize);
    return result;
  }

  /** Heap helpers, ordered by cost. */
  private static upHeapCost(heap: Array<DisiWrapper<Scorer>>, i: number): void {
    const node = heap[i]!;
    const nodeCost = node.cost;
    let j = DisiPriorityQueue.parentNode(i);
    while (j >= 0 && nodeCost < heap[j]!.cost) {
      heap[i] = heap[j]!;
      i = j;
      j = DisiPriorityQueue.parentNode(j);
    }
    heap[i] = node;
  }

  private static downHeapCost(heap: Array<DisiWrapper<Scorer>>, size: number): void {
    let i = 0;
    const node = heap[0]!;
    let j = DisiPriorityQueue.leftNode(i);
    if (j < size) {
      let k = DisiPriorityQueue.rightNode(j);
      if (k < size && heap[k]!.cost < heap[j]!.cost) {
        j = k;
      }
      if (heap[j]!.cost < node.cost) {
        do {
          heap[i] = heap[j]!;
          i = j;
          j = DisiPriorityQueue.leftNode(i);
          k = DisiPriorityQueue.rightNode(j);
          if (k < size && heap[k]!.cost < heap[j]!.cost) {
            j = k;
          }
        } while (j < size && heap[j]!.cost < node.cost);
        heap[i] = node;
      }
    }
  }
}
