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
// Port of org.apache.lucene.search.TopFieldCollector (Lucene 5.2.1). Java floats are rounded with Math.fround.
// Deviation: Java's anonymous leaf collectors are closures over the collector (`self`).

import { IllegalArgumentException } from "../errors.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { FieldComparator } from "./FieldComparator.js";
import { FieldDoc } from "./FieldDoc.js";
import { FieldValueHitQueue, FieldValueHitQueueEntry as Entry } from "./FieldValueHitQueue.js";
import type { LeafCollector } from "./LeafCollector.js";
import type { LeafFieldComparator } from "./LeafFieldComparator.js";
import { ScoreDoc } from "./ScoreDoc.js";
import type { Scorer } from "./Scorer.js";
import type { Sort } from "./Sort.js";
import { TopFieldDocs } from "./TopDocs.js";
import type { TopDocs } from "./TopDocs.js";
import { TopDocsCollector } from "./TopDocsCollector.js";

const FLOAT_MIN_NORMAL = 1.17549435e-38;

/** Base class for leaf collectors with a single comparator. */
abstract class OneComparatorLeafCollector implements LeafCollector {
  protected readonly comparator: LeafFieldComparator;
  protected readonly reverseMul: number;
  protected scorer!: Scorer;

  constructor(comparator: LeafFieldComparator, reverseMul: number) {
    this.comparator = comparator;
    this.reverseMul = reverseMul;
  }

  setScorer(scorer: Scorer): void {
    this.scorer = scorer;
    this.comparator.setScorer(scorer);
  }

  abstract collect(doc: number): void;
}

/** Base class for leaf collectors with several comparators. */
abstract class MultiComparatorLeafCollector implements LeafCollector {
  protected readonly comparators: LeafFieldComparator[];
  protected readonly reverseMul: number[];
  protected readonly firstComparator: LeafFieldComparator;
  protected readonly firstReverseMul: number;
  protected scorer!: Scorer;

  constructor(comparators: LeafFieldComparator[], reverseMul: number[]) {
    this.comparators = comparators;
    this.reverseMul = reverseMul;
    this.firstComparator = comparators[0]!;
    this.firstReverseMul = reverseMul[0]!;
  }

  protected compareBottom(doc: number): number {
    let cmp = this.firstReverseMul * this.firstComparator.compareBottom(doc);
    if (cmp !== 0) return cmp;
    for (let i = 1; i < this.comparators.length; ++i) {
      cmp = this.reverseMul[i]! * this.comparators[i]!.compareBottom(doc);
      if (cmp !== 0) return cmp;
    }
    return 0;
  }

  protected copy(slot: number, doc: number): void {
    for (const comparator of this.comparators) comparator.copy(slot, doc);
  }

  protected setBottom(slot: number): void {
    for (const comparator of this.comparators) comparator.setBottom(slot);
  }

  protected compareTop(doc: number): number {
    let cmp = this.firstReverseMul * this.firstComparator.compareTop(doc);
    if (cmp !== 0) return cmp;
    for (let i = 1; i < this.comparators.length; ++i) {
      cmp = this.reverseMul[i]! * this.comparators[i]!.compareTop(doc);
      if (cmp !== 0) return cmp;
    }
    return 0;
  }

  setScorer(scorer: Scorer): void {
    this.scorer = scorer;
    for (const comparator of this.comparators) comparator.setScorer(scorer);
  }

  abstract collect(doc: number): void;
}

const EMPTY_SCOREDOCS: ScoreDoc[] = [];

/**
 * A {@link Collector} that sorts by {@link SortField} using {@link FieldComparator}s.
 */
export abstract class TopFieldCollector extends TopDocsCollector<Entry> {
  private readonly fillFields: boolean;

  // Stores the maximum score value encountered, needed for normalizing. If document scores are not tracked, this value is initialized to NaN.
  /** @internal */ maxScore = Number.NaN;

  /** @internal */ readonly numHits: number;
  /** @internal */ bottom: Entry | null = null;
  /** @internal */ queueFull = false;
  /** @internal */ docBase = 0;
  /** @internal */ readonly needsScores_: boolean;

  // Declaring the constructor private prevents extending this class by anyone else.
  protected constructor(pq: FieldValueHitQueue<Entry>, numHits: number, fillFields: boolean, needsScores: boolean) {
    super(pq);
    this.needsScores_ = needsScores;
    this.numHits = numHits;
    this.fillFields = fillFields;
  }

  needsScores(): boolean {
    return this.needsScores_;
  }

  /**
   * Creates a new {@link TopFieldCollector} from the given arguments. After a previous page, pass the last {@link FieldDoc} as `after`.
   */
  static create(sort: Sort, numHits: number, fillFields: boolean, trackDocScores: boolean, trackMaxScore: boolean): TopFieldCollector;
  static create(sort: Sort, numHits: number, after: FieldDoc | null, fillFields: boolean, trackDocScores: boolean, trackMaxScore: boolean): TopFieldCollector;
  static create(sort: Sort, numHits: number, a: boolean | FieldDoc | null, b: boolean, c: boolean, d?: boolean): TopFieldCollector {
    let after: FieldDoc | null;
    let fillFields: boolean;
    let trackDocScores: boolean;
    let trackMaxScore: boolean;
    if (d === undefined) {
      after = null;
      fillFields = a as boolean;
      trackDocScores = b;
      trackMaxScore = c;
    } else {
      after = a as FieldDoc | null;
      fillFields = b;
      trackDocScores = c;
      trackMaxScore = d;
    }

    if (sort.fields.length === 0) {
      throw new IllegalArgumentException("Sort must contain at least one field");
    }

    if (numHits <= 0) {
      throw new IllegalArgumentException("numHits must be > 0; please use TotalHitCountCollector if you just need the total hit count");
    }

    const queue = FieldValueHitQueue.create(sort.fields, numHits);

    if (after === null) {
      // inform a static analyzer that comparators are never null
      if (trackMaxScore) return new ScoringMaxScoreCollector(sort, queue, numHits, fillFields);
      else if (trackDocScores) return new ScoringNoMaxScoreCollector(sort, queue, numHits, fillFields);
      return new NonScoringCollector(sort, queue, numHits, fillFields);
    }
    if (after.fields === null) {
      throw new IllegalArgumentException("after.fields wasn't set; you must pass fillFields=true for the previous search");
    }

    if (after.fields.length !== sort.getSort().length) {
      throw new IllegalArgumentException("after.fields has " + after.fields.length + " values but sort has " + sort.getSort().length);
    }

    return new PagingFieldCollector(sort, queue, after, numHits, fillFields, trackDocScores, trackMaxScore);
  }

  /** @internal */
  add(slot: number, doc: number, score: number): void {
    this.bottom = this.pq.add(new Entry(slot, this.docBase + doc, score));
    this.queueFull = this.totalHits === this.numHits;
  }

  /** @internal Updates the bottom (and score when given) of the queue. */
  updateBottom(doc: number, score?: number): void {
    this.bottom!.doc = this.docBase + doc;
    if (score !== undefined) this.bottom!.score = Math.fround(score);
    this.bottom = this.pq.updateTop();
  }

  /** @internal */
  bumpTotalHits(): number {
    return ++this.totalHits;
  }

  /** @internal */
  getTotalHitsInternal(): number {
    return this.totalHits;
  }

  /** @internal */
  getQueue(): FieldValueHitQueue<Entry> {
    return this.pq as FieldValueHitQueue<Entry>;
  }

  /** @internal */
  setBottomEntry(e: Entry): void {
    this.bottom = e;
  }

  /** @internal */
  addToQueue(e: Entry): Entry {
    return this.pq.add(e)!;
  }

  protected override populateResults(results: ScoreDoc[], howMany: number): void {
    if (this.fillFields) {
      // avoid casting if unnecessary.
      const queue = this.pq as FieldValueHitQueue<Entry>;
      for (let i = howMany - 1; i >= 0; i--) {
        results[i] = queue.fillFields(queue.pop()!);
      }
    } else {
      for (let i = howMany - 1; i >= 0; i--) {
        const entry = this.pq.pop()!;
        results[i] = new FieldDoc(entry.doc, entry.score);
      }
    }
  }

  protected override newTopDocs(results: ScoreDoc[] | null, _start: number): TopDocs {
    if (results === null) {
      results = EMPTY_SCOREDOCS;
      // Set maxScore to NaN, in case this is a maxScore tracking collector.
      this.maxScore = Number.NaN;
    }

    // If this is a maxScoring tracking collector and there were no results,
    return new TopFieldDocs(this.totalHits, results, (this.pq as FieldValueHitQueue<Entry>).getFields(), this.maxScore);
  }

  override topDocs(start: number = 0, howMany?: number): TopFieldDocs {
    return super.topDocs(start, howMany) as TopFieldDocs;
  }

}

/** Implements a TopFieldCollector over one SortField criteria, without tracking document scores and maxScore. */
class NonScoringCollector extends TopFieldCollector {
  private readonly queue: FieldValueHitQueue<Entry>;

  constructor(sort: Sort, queue: FieldValueHitQueue<Entry>, numHits: number, fillFields: boolean) {
    super(queue, numHits, fillFields, sort.needsScores());
    this.queue = queue;
  }

  getLeafCollector(context: LeafReaderContext): LeafCollector {
    this.docBase = context.docBase;
    const self = this;
    const comparators = this.queue.getComparators(context);
    const reverseMul = this.queue.getReverseMul();

    if (comparators.length === 1) {
      return new (class extends OneComparatorLeafCollector {
        collect(doc: number): void {
          const totalHits = self.bumpTotalHits();
          if (self.queueFull) {
            if (this.reverseMul * this.comparator.compareBottom(doc) <= 0) {
              // since docs are visited in doc Id order, if compare is 0, it means this document is largest than anything else in the queue, and therefore not competitive.
              return;
            }

            // This hit is competitive - replace bottom element in queue & adjustTop
            this.comparator.copy(self.bottom!.slot, doc);
            self.updateBottom(doc);
            this.comparator.setBottom(self.bottom!.slot);
          } else {
            // Startup transient: queue hasn't gathered numHits yet
            const slot = totalHits - 1;
            // Copy hit into queue
            this.comparator.copy(slot, doc);
            self.add(slot, doc, Number.NaN);
            if (self.queueFull) this.comparator.setBottom(self.bottom!.slot);
          }
        }
      })(comparators[0]!, reverseMul[0]!);
    }
    return new (class extends MultiComparatorLeafCollector {
      collect(doc: number): void {
        const totalHits = self.bumpTotalHits();
        if (self.queueFull) {
          if (this.compareBottom(doc) <= 0) {
            // since docs are visited in doc Id order, if compare is 0, it means this document is largest than anything else in the queue, and therefore not competitive.
            return;
          }

          // This hit is competitive - replace bottom element in queue & adjustTop
          this.copy(self.bottom!.slot, doc);
          self.updateBottom(doc);
          this.setBottom(self.bottom!.slot);
        } else {
          // Startup transient: queue hasn't gathered numHits yet
          const slot = totalHits - 1;
          // Copy hit into queue
          this.copy(slot, doc);
          self.add(slot, doc, Number.NaN);
          if (self.queueFull) this.setBottom(self.bottom!.slot);
        }
      }
    })(comparators, reverseMul);
  }
}

/** Implements a TopFieldCollector over one SortField criteria, with tracking document scores but no maxScore. */
class ScoringNoMaxScoreCollector extends TopFieldCollector {
  private readonly queue: FieldValueHitQueue<Entry>;

  constructor(_sort: Sort, queue: FieldValueHitQueue<Entry>, numHits: number, fillFields: boolean) {
    super(queue, numHits, fillFields, true);
    this.queue = queue;
  }

  getLeafCollector(context: LeafReaderContext): LeafCollector {
    this.docBase = context.docBase;
    const self = this;
    const comparators = this.queue.getComparators(context);
    const reverseMul = this.queue.getReverseMul();

    if (comparators.length === 1) {
      return new (class extends OneComparatorLeafCollector {
        collect(doc: number): void {
          const totalHits = self.bumpTotalHits();
          if (self.queueFull) {
            if (this.reverseMul * this.comparator.compareBottom(doc) <= 0) {
              // since docs are visited in doc Id order, if compare is 0, it means this document is largest than anything else in the queue, and therefore not competitive.
              return;
            }

            // Compute the score only if the hit is competitive.
            const score = this.scorer.score();

            // This hit is competitive - replace bottom element in queue & adjustTop
            this.comparator.copy(self.bottom!.slot, doc);
            self.updateBottom(doc, score);
            this.comparator.setBottom(self.bottom!.slot);
          } else {
            // Compute the score only if the hit is competitive.
            const score = this.scorer.score();

            // Startup transient: queue hasn't gathered numHits yet
            const slot = totalHits - 1;
            // Copy hit into queue
            this.comparator.copy(slot, doc);
            self.add(slot, doc, score);
            if (self.queueFull) this.comparator.setBottom(self.bottom!.slot);
          }
        }
      })(comparators[0]!, reverseMul[0]!);
    }
    return new (class extends MultiComparatorLeafCollector {
      collect(doc: number): void {
        const totalHits = self.bumpTotalHits();
        if (self.queueFull) {
          if (this.compareBottom(doc) <= 0) {
            // since docs are visited in doc Id order, if compare is 0, it means this document is largest than anything else in the queue, and therefore not competitive.
            return;
          }

          // Compute the score only if the hit is competitive.
          const score = this.scorer.score();

          // This hit is competitive - replace bottom element in queue & adjustTop
          this.copy(self.bottom!.slot, doc);
          self.updateBottom(doc, score);
          this.setBottom(self.bottom!.slot);
        } else {
          // Compute the score only if the hit is competitive.
          const score = this.scorer.score();

          // Startup transient: queue hasn't gathered numHits yet
          const slot = totalHits - 1;
          // Copy hit into queue
          this.copy(slot, doc);
          self.add(slot, doc, score);
          if (self.queueFull) this.setBottom(self.bottom!.slot);
        }
      }
    })(comparators, reverseMul);
  }
}

/** Implements a TopFieldCollector over one SortField criteria, with tracking document scores and maxScore. */
class ScoringMaxScoreCollector extends TopFieldCollector {
  private readonly queue: FieldValueHitQueue<Entry>;

  constructor(_sort: Sort, queue: FieldValueHitQueue<Entry>, numHits: number, fillFields: boolean) {
    super(queue, numHits, fillFields, true);
    this.queue = queue;
    this.maxScore = FLOAT_MIN_NORMAL; // otherwise we would keep NaN
  }

  getLeafCollector(context: LeafReaderContext): LeafCollector {
    this.docBase = context.docBase;
    const self = this;
    const comparators = this.queue.getComparators(context);
    const reverseMul = this.queue.getReverseMul();

    if (comparators.length === 1) {
      return new (class extends OneComparatorLeafCollector {
        collect(doc: number): void {
          const score = this.scorer.score();
          if (score > self.maxScore) self.maxScore = score;
          const totalHits = self.bumpTotalHits();
          if (self.queueFull) {
            if (this.reverseMul * this.comparator.compareBottom(doc) <= 0) {
              // since docs are visited in doc Id order, if compare is 0, it means this document is largest than anything else in the queue, and therefore not competitive.
              return;
            }

            // This hit is competitive - replace bottom element in queue & adjustTop
            this.comparator.copy(self.bottom!.slot, doc);
            self.updateBottom(doc, score);
            this.comparator.setBottom(self.bottom!.slot);
          } else {
            // Startup transient: queue hasn't gathered numHits yet
            const slot = totalHits - 1;
            // Copy hit into queue
            this.comparator.copy(slot, doc);
            self.add(slot, doc, score);
            if (self.queueFull) this.comparator.setBottom(self.bottom!.slot);
          }
        }
      })(comparators[0]!, reverseMul[0]!);
    }
    return new (class extends MultiComparatorLeafCollector {
      collect(doc: number): void {
        const score = this.scorer.score();
        if (score > self.maxScore) self.maxScore = score;
        const totalHits = self.bumpTotalHits();
        if (self.queueFull) {
          if (this.compareBottom(doc) <= 0) {
            // since docs are visited in doc Id order, if compare is 0, it means this document is largest than anything else in the queue, and therefore not competitive.
            return;
          }

          // This hit is competitive - replace bottom element in queue & adjustTop
          this.copy(self.bottom!.slot, doc);
          self.updateBottom(doc, score);
          this.setBottom(self.bottom!.slot);
        } else {
          // Startup transient: queue hasn't gathered numHits yet
          const slot = totalHits - 1;
          // Copy hit into queue
          this.copy(slot, doc);
          self.add(slot, doc, score);
          if (self.queueFull) this.setBottom(self.bottom!.slot);
        }
      }
    })(comparators, reverseMul);
  }
}

/** Implements a TopFieldCollector when after != null. */
class PagingFieldCollector extends TopFieldCollector {
  private collectedHits = 0;
  private readonly queue: FieldValueHitQueue<Entry>;
  private readonly trackDocScores: boolean;
  private readonly trackMaxScore: boolean;
  private readonly after: FieldDoc;

  constructor(sort: Sort, queue: FieldValueHitQueue<Entry>, after: FieldDoc, numHits: number, fillFields: boolean, trackDocScores: boolean, trackMaxScore: boolean) {
    super(queue, numHits, fillFields, trackDocScores || trackMaxScore || sort.needsScores());
    this.queue = queue;
    this.trackDocScores = trackDocScores;
    this.trackMaxScore = trackMaxScore;
    this.after = after;

    // Must set maxScore to NEG_INF, or otherwise Math.max always returns NaN.
    this.maxScore = Number.NEGATIVE_INFINITY;

    // Tell all comparators their top value:
    const comparators = queue.getComparators();
    for (let i = 0; i < comparators.length; i++) {
      (comparators[i] as FieldComparator<unknown>).setTopValue(after.fields![i]);
    }
  }

  getLeafCollector(context: LeafReaderContext): LeafCollector {
    this.docBase = context.docBase;
    const afterDoc = this.after.doc - this.docBase;
    const self = this;
    const leaf = new (class extends MultiComparatorLeafCollector {
      collect(doc: number): void {
        self.bumpTotalHits();

        // Compute the score if tracking max score:
        let score = Number.NaN;
        if (self.trackMaxScore) {
          score = this.scorer.score();
          if (score > self.maxScore) self.maxScore = score;
        }

        // Check if this hit was already collected on a previous page:
        if (self.queueFull) {
          // Fastmatch: return if this hit is no better than the "bottom" entry in the queue
          const cmp = this.compareBottom(doc);
          if (cmp <= 0) return;
        }

        const topCmp = this.compareTop(doc);
        if (topCmp > 0 || (topCmp === 0 && doc <= afterDoc)) {
          // Already collected on a previous page
          return;
        }

        if (self.queueFull) {
          // This hit is competitive - replace bottom element in queue & adjustTop
          this.copy(self.bottom!.slot, doc);

          // Compute score if we haven't done so already
          if (self.trackDocScores && !self.trackMaxScore) score = this.scorer.score();

          self.updateBottom(doc, score);

          this.setBottom(self.bottom!.slot);
        } else {
          self.collectedHits++;

          // Startup transient: queue hasn't gathered numHits yet
          const slot = self.collectedHits - 1;
          // Copy hit into queue
          this.copy(slot, doc);

          // Compute score if we haven't done so already
          if (self.trackDocScores && !self.trackMaxScore) score = this.scorer.score();

          self.setBottomEntry(self.addToQueue(new Entry(slot, self.docBase + doc, score)));
          self.queueFull = self.collectedHits === self.numHits;
          if (self.queueFull) this.setBottom(self.bottom!.slot);
        }
      }
    })(this.queue.getComparators(context), this.queue.getReverseMul());
    return leaf;
  }
}
