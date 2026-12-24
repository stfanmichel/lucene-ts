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
// Port of org.apache.lucene.search.FieldValueHitQueue (Lucene 5.2.1).

import { IllegalArgumentException } from "../errors.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { lassert } from "../util/assertions.js";
import { PriorityQueue } from "../util/PriorityQueue.js";
import type { FieldComparator } from "./FieldComparator.js";
import { FieldDoc } from "./FieldDoc.js";
import type { LeafFieldComparator } from "./LeafFieldComparator.js";
import { ScoreDoc } from "./ScoreDoc.js";
import type { SortField } from "./SortField.js";

/** Expert: A hit queue for sorting by hits by terms in more than one field. */
export abstract class FieldValueHitQueue<T extends FieldValueHitQueueEntry> extends PriorityQueue<T> {
  protected readonly fields: SortField[];
  protected readonly comparators: Array<FieldComparator<unknown>>;
  protected readonly reverseMul: number[];

  // Stores the sort criteria being used.
  protected constructor(fields: SortField[], size: number) {
    super(size);
    // When we get here, fields.length is guaranteed to be > 0, therefore no need to check it again.

    // All these are required by this class's API - need to return arrays. Therefore even in the case of a single comparator, create an array anyway.
    this.fields = fields;
    const numComparators = fields.length;
    this.comparators = new Array(numComparators);
    this.reverseMul = new Array<number>(numComparators);
    for (let i = 0; i < numComparators; ++i) {
      const field = fields[i]!;
      this.reverseMul[i] = field.getReverse() ? -1 : 1;
      this.comparators[i] = field.getComparator(size, i);
    }
  }

  /** Creates a hit queue sorted by the given list of fields. */
  static create(fields: SortField[], size: number): FieldValueHitQueue<FieldValueHitQueueEntry> {
    if (fields.length === 0) {
      throw new IllegalArgumentException("Sort must contain at least one field");
    }

    if (fields.length === 1) {
      return new OneComparatorFieldValueHitQueue(fields, size);
    }
    return new MultiComparatorsFieldValueHitQueue(fields, size);
  }

  getComparators(): Array<FieldComparator<unknown>>;
  getComparators(context: LeafReaderContext): LeafFieldComparator[];
  getComparators(context?: LeafReaderContext): Array<FieldComparator<unknown>> | LeafFieldComparator[] {
    if (context === undefined) return this.comparators;
    const comparators = new Array<LeafFieldComparator>(this.comparators.length);
    for (let i = 0; i < comparators.length; ++i) {
      comparators[i] = this.comparators[i]!.getLeafComparator(context);
    }
    return comparators;
  }

  getReverseMul(): number[] {
    return this.reverseMul;
  }

  /** Given a queue Entry, creates a corresponding FieldDoc that contains the values used to sort the given document. */
  fillFields(entry: FieldValueHitQueueEntry): FieldDoc {
    const n = this.comparators.length;
    const fields = new Array<unknown>(n);
    for (let i = 0; i < n; ++i) {
      fields[i] = this.comparators[i]!.value(entry.slot);
    }
    // if (maxscore > 1.0f) doc.score /= maxscore;
    return new FieldDoc(entry.doc, entry.score, fields);
  }

  /** Returns the SortFields being used by this hit queue. */
  getFields(): SortField[] {
    return this.fields;
  }
}

/** An implementation of {@link FieldValueHitQueue} entries: a ScoreDoc that remembers its comparator slot. */
export class FieldValueHitQueueEntry extends ScoreDoc {
  slot: number;

  constructor(slot: number, doc: number, score: number) {
    super(doc, score);
    this.slot = slot;
  }

  override toString(): string {
    return "slot:" + this.slot + " " + super.toString();
  }
}
export { FieldValueHitQueueEntry as Entry };

/** An implementation of {@link FieldValueHitQueue} which is optimized in case there is just one comparator. */
class OneComparatorFieldValueHitQueue extends FieldValueHitQueue<FieldValueHitQueueEntry> {
  private readonly oneReverseMul: number;
  private readonly oneComparator: FieldComparator<unknown>;

  constructor(fields: SortField[], size: number) {
    super(fields, size);
    lassert(() => fields.length === 1);
    this.oneComparator = this.comparators[0]!;
    this.oneReverseMul = this.reverseMul[0]!;
  }

  protected lessThan(hitA: FieldValueHitQueueEntry, hitB: FieldValueHitQueueEntry): boolean {
    lassert(() => hitA !== hitB);
    lassert(() => hitA.slot !== hitB.slot);

    const c = this.oneReverseMul * this.oneComparator.compare(hitA.slot, hitB.slot);
    if (c !== 0) return c > 0;

    // avoid random sort order that could lead to duplicates (bug #31241):
    return hitA.doc > hitB.doc;
  }
}

/** An implementation of {@link FieldValueHitQueue} which is optimized in case there is more than one comparator. */
class MultiComparatorsFieldValueHitQueue extends FieldValueHitQueue<FieldValueHitQueueEntry> {
  constructor(fields: SortField[], size: number) {
    super(fields, size);
  }

  protected lessThan(hitA: FieldValueHitQueueEntry, hitB: FieldValueHitQueueEntry): boolean {
    lassert(() => hitA !== hitB);
    lassert(() => hitA.slot !== hitB.slot);

    const numComparators = this.comparators.length;
    for (let i = 0; i < numComparators; ++i) {
      const c = this.reverseMul[i]! * this.comparators[i]!.compare(hitA.slot, hitB.slot);
      if (c !== 0) {
        // Short circuit
        return c > 0;
      }
    }

    // avoid random sort order that could lead to duplicates (bug #31241):
    return hitA.doc > hitB.doc;
  }
}
