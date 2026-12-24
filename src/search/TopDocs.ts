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

// Port of org.apache.lucene.search.TopDocs (Lucene 5.2.1).
// Deviation: only the score-ordered TopDocs.merge is ported; the Sort-based merge (MergeSortQueue, TopFieldDocs) is added
// with the sorting classes (FieldComparator, Sort, SortField, FieldDoc).

import { PriorityQueue } from "../util/PriorityQueue.js";
import { Float } from "../util/JavaNumbers.js";
import { lassert } from "../util/assertions.js";
import { IllegalArgumentException } from "../errors.js";
import type { FieldComparator } from "./FieldComparator.js";
import { FieldDoc } from "./FieldDoc.js";
import type { ScoreDoc } from "./ScoreDoc.js";
import type { Sort } from "./Sort.js";
import type { SortField } from "./SortField.js";

/** Represents hits returned by {@link IndexSearcher#search(Query,int)}. */
export class TopDocs {
  /** The total number of hits for the query. */
  totalHits: number;

  /** The top hits for the query. */
  scoreDocs: ScoreDoc[];

  /** Stores the maximum score value encountered, needed for normalizing. */
  private maxScore: number;

  /** Returns the maximum score value encountered. Note that in case scores are not tracked, this returns {@link Float#NaN}. */
  getMaxScore(): number {
    return this.maxScore;
  }

  /** Sets the maximum score value encountered. */
  setMaxScore(maxScore: number): void {
    this.maxScore = Math.fround(maxScore);
  }

  /** Constructs a TopDocs with a default maxScore=Float.NaN. */
  constructor(totalHits: number, scoreDocs: ScoreDoc[], maxScore: number = Number.NaN) {
    this.totalHits = totalHits;
    this.scoreDocs = scoreDocs;
    this.maxScore = Math.fround(maxScore);
  }

  /** Returns a new TopDocs, containing topN results across the provided TopDocs, sorting by score (or by the given {@link Sort} when the first argument is a Sort, with TopFieldDocs shards). Each {@link TopDocs} instance must be sorted. */
  static merge(topN: number, shardHits: TopDocs[]): TopDocs;
  static merge(start: number, topN: number, shardHits: TopDocs[]): TopDocs;
  static merge(sort: Sort, topN: number, shardHits: TopFieldDocs[]): TopFieldDocs;
  static merge(sort: Sort, start: number, topN: number, shardHits: TopFieldDocs[]): TopFieldDocs;
  static merge(a: number | Sort, b: number | TopDocs[], c?: number | TopDocs[], d?: TopDocs[]): TopDocs {
    if (typeof a !== "number") {
      // Sort variants
      if (a === null || a === undefined) throw new IllegalArgumentException("sort must be non-null when merging field-docs");
      if (d === undefined) return TopDocs.mergeAux(a, 0, b as number, c as TopDocs[]);
      return TopDocs.mergeAux(a, b as number, c as number, d);
    }
    if (c === undefined) {
      return TopDocs.mergeAux(null, 0, a, b as TopDocs[]);
    }
    return TopDocs.mergeAux(null, a, b as number, c as TopDocs[]);
  }

  private static mergeAux(sort: Sort | null, start: number, size: number, shardHits: TopDocs[]): TopDocs {
    const queue: PriorityQueue<ShardRef> = sort === null ? new ScoreMergeSortQueue(shardHits) : new MergeSortQueue(sort, shardHits);

    let totalHitCount = 0;
    let availHitCount = 0;
    let maxScore: number = Float.MIN_VALUE;
    for (let shardIDX = 0; shardIDX < shardHits.length; shardIDX++) {
      const shard = shardHits[shardIDX]!;
      // totalHits can be non-zero even if no hits were collected, when searchAfter was used:
      totalHitCount = (totalHitCount + shard.totalHits) | 0;
      if (shard.scoreDocs !== null && shard.scoreDocs.length > 0) {
        availHitCount += shard.scoreDocs.length;
        queue.add(new ShardRef(shardIDX));
        maxScore = Math.max(maxScore, shard.getMaxScore());
      }
    }

    if (availHitCount === 0) {
      maxScore = Number.NaN;
    }

    let hits: ScoreDoc[];
    if (availHitCount <= start) {
      hits = [];
    } else {
      hits = new Array<ScoreDoc>(Math.min(size, availHitCount - start));
      const requestedResultWindow = start + size;
      const numIterOnHits = Math.min(availHitCount, requestedResultWindow);
      let hitUpto = 0;
      while (hitUpto < numIterOnHits) {
        lassert(() => queue.size() > 0);
        const ref = queue.pop()!;
        const hit = shardHits[ref.shardIndex]!.scoreDocs[ref.hitIndex++]!;
        hit.shardIndex = ref.shardIndex;
        if (hitUpto >= start) {
          hits[hitUpto - start] = hit;
        }

        hitUpto++;

        if (ref.hitIndex < shardHits[ref.shardIndex]!.scoreDocs.length) {
          // Not done with this these TopDocs yet:
          queue.add(ref);
        }
      }
    }

    if (sort === null) return new TopDocs(totalHitCount, hits, maxScore);
    return new TopFieldDocs(totalHitCount, hits, sort.getSort(), maxScore);
  }
}

class ShardRef {
  // Which shard (index into shardHits[]):
  readonly shardIndex: number;

  // Which hit within the shard:
  hitIndex = 0;

  constructor(shardIndex: number) {
    this.shardIndex = shardIndex;
  }

  toString(): string {
    return "ShardRef(shardIndex=" + this.shardIndex + " hitIndex=" + this.hitIndex + ")";
  }
}

// Specialized MergeSortQueue that just merges by score descending, shardIndex ascending, hitIndex ascending:
class ScoreMergeSortQueue extends PriorityQueue<ShardRef> {
  private readonly shardHits: ScoreDoc[][];

  constructor(shardHits: TopDocs[]) {
    super(shardHits.length);
    this.shardHits = new Array<ScoreDoc[]>(shardHits.length);
    for (let shardIDX = 0; shardIDX < shardHits.length; shardIDX++) {
      this.shardHits[shardIDX] = shardHits[shardIDX]!.scoreDocs;
    }
  }

  // Returns true if first is < second
  protected lessThan(first: ShardRef, second: ShardRef): boolean {
    lassert(() => first !== second);
    const firstScore = this.shardHits[first.shardIndex]![first.hitIndex]!.score;
    const secondScore = this.shardHits[second.shardIndex]![second.hitIndex]!.score;

    if (firstScore < secondScore) {
      return false;
    } else if (firstScore > secondScore) {
      return true;
    } else {
      // Tie break: earlier shard wins
      if (first.shardIndex < second.shardIndex) {
        return true;
      } else if (first.shardIndex > second.shardIndex) {
        return false;
      } else {
        // Tie break in same shard: resolve however the shard had resolved it:
        lassert(() => first.hitIndex !== second.hitIndex);
        return first.hitIndex < second.hitIndex;
      }
    }
  }
}

/** Represents hits returned by {@link IndexSearcher#search(Query,int,Sort)}. */
export class TopFieldDocs extends TopDocs {
  /** The fields which were used to sort results by. */
  fields: SortField[];

  /** Creates one of these objects. */
  constructor(totalHits: number, scoreDocs: ScoreDoc[], fields: SortField[], maxScore: number) {
    super(totalHits, scoreDocs, maxScore);
    this.fields = fields;
  }
}

class MergeSortQueue extends PriorityQueue<ShardRef> {
  // These are really FieldDoc instances:
  private readonly shardHits: ScoreDoc[][];
  private readonly comparators: Array<FieldComparator<unknown>>;
  private readonly reverseMul: number[];

  constructor(sort: Sort, shardHits: TopDocs[]) {
    super(shardHits.length);
    this.shardHits = new Array<ScoreDoc[]>(shardHits.length);
    for (let shardIDX = 0; shardIDX < shardHits.length; shardIDX++) {
      const shard = shardHits[shardIDX]!.scoreDocs;
      if (shard !== null) {
        this.shardHits[shardIDX] = shard;
        // Fail gracefully if API is misused:
        for (let hitIDX = 0; hitIDX < shard.length; hitIDX++) {
          const sd = shard[hitIDX]!;
          if (!(sd instanceof FieldDoc)) {
            throw new IllegalArgumentException("shard " + shardIDX + " was not sorted by the provided Sort (expected FieldDoc but got ScoreDoc)");
          }
          if (sd.fields === null) {
            throw new IllegalArgumentException("shard " + shardIDX + " did not set sort field values (FieldDoc.fields is null); you must pass fillFields=true to IndexSearcher.search on each shard");
          }
        }
      }
    }

    const sortFields = sort.getSort();
    this.comparators = new Array(sortFields.length);
    this.reverseMul = new Array<number>(sortFields.length);
    for (let compIDX = 0; compIDX < sortFields.length; compIDX++) {
      const sortField = sortFields[compIDX]!;
      this.comparators[compIDX] = sortField.getComparator(1, compIDX);
      this.reverseMul[compIDX] = sortField.getReverse() ? -1 : 1;
    }
  }

  // Returns true if first is < second
  protected lessThan(first: ShardRef, second: ShardRef): boolean {
    lassert(() => first !== second);
    const firstFD = this.shardHits[first.shardIndex]![first.hitIndex] as FieldDoc;
    const secondFD = this.shardHits[second.shardIndex]![second.hitIndex] as FieldDoc;

    for (let compIDX = 0; compIDX < this.comparators.length; compIDX++) {
      const comp = this.comparators[compIDX]!;
      const cmp = this.reverseMul[compIDX]! * comp.compareValues(firstFD.fields![compIDX], secondFD.fields![compIDX]);
      if (cmp !== 0) return cmp < 0;
    }

    // Tie break: earlier shard wins
    if (first.shardIndex < second.shardIndex) return true;
    else if (first.shardIndex > second.shardIndex) return false;
    // Tie break in same shard: resolve however the shard had resolved it:
    lassert(() => first.hitIndex !== second.hitIndex);
    return first.hitIndex < second.hitIndex;
  }
}
