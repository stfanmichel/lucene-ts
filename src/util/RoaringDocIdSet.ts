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

// Port of org.apache.lucene.util.RoaringDocIdSet (Lucene 5.2.1).
// Deviations: short[] is a Uint16Array (values are read back with `& 0xFFFF` in Java, a no-op here); the private nested classes are module-level;
// BASE_RAM_BYTES_USED (64-bit JVM, compressed oops): RoaringDocIdSet 12 + 4 (docIdSets) + 4 (cardinality) + 8 (ramBytesUsed) = 28 -> 32; ShortArrayDocIdSet 12 + 4 -> 16.

import { IllegalArgumentException } from "../errors.js";
import { DocIdSet } from "../search/DocIdSet.js";
import { DocIdSetIterator } from "../search/DocIdSetIterator.js";
import { BitDocIdSet } from "./BitDocIdSet.js";
import { FixedBitSet } from "./FixedBitSet.js";
import { NotDocIdSet } from "./NotDocIdSet.js";
import { RamUsageEstimator } from "./RamUsageEstimator.js";
import { lassert } from "./assertions.js";

const BLOCK_SIZE = 1 << 16;
const MAX_ARRAY_LENGTH = 1 << 12;
const BASE_RAM_BYTES_USED = RamUsageEstimator.alignObjectSize(12 + 4 + 4 + 8);
const SHORT_ARRAY_BASE_RAM_BYTES_USED = RamUsageEstimator.alignObjectSize(12 + 4);

/** A builder of {@link RoaringDocIdSet}s. */
export class RoaringDocIdSetBuilder {
    private readonly maxDoc: number;
  private readonly sets: Array<DocIdSet | null>;

  private cardinality = 0;
  private lastDocId: number;
  private currentBlock: number;
  private currentBlockCardinality = 0;

  // We start by filling the buffer and when it's full we copy the content of the buffer to the FixedBitSet and put further documents in that bitset
  private readonly buffer: Uint16Array;
  private denseBuffer: FixedBitSet | null = null;

  /** Sole constructor. */
  constructor(maxDoc: number) {
    this.maxDoc = maxDoc;
    this.sets = new Array<DocIdSet | null>((maxDoc + (1 << 16) - 1) >>> 16).fill(null);
    this.lastDocId = -1;
    this.currentBlock = -1;
    this.buffer = new Uint16Array(MAX_ARRAY_LENGTH);
  }

  private flush(): void {
    lassert(() => this.currentBlockCardinality <= BLOCK_SIZE);
    if (this.currentBlockCardinality <= MAX_ARRAY_LENGTH) {
      // Use sparse encoding
      lassert(() => this.denseBuffer === null);
      if (this.currentBlockCardinality > 0) {
        this.sets[this.currentBlock] = new ShortArrayDocIdSet(this.buffer.slice(0, this.currentBlockCardinality));
      }
    } else {
      lassert(() => this.denseBuffer !== null);
      const denseBuffer = this.denseBuffer as FixedBitSet;
      lassert(() => denseBuffer.cardinality() === this.currentBlockCardinality);
      if (denseBuffer.length() === BLOCK_SIZE && BLOCK_SIZE - this.currentBlockCardinality < MAX_ARRAY_LENGTH) {
        // Doc ids are very dense, inverse the encoding
        const excludedDocs = new Uint16Array(BLOCK_SIZE - this.currentBlockCardinality);
        denseBuffer.flip(0, denseBuffer.length());
        let excludedDoc = -1;
        for (let i = 0; i < excludedDocs.length; ++i) {
          excludedDoc = denseBuffer.nextSetBit(excludedDoc + 1);
          lassert(() => excludedDoc !== DocIdSetIterator.NO_MORE_DOCS);
          excludedDocs[i] = excludedDoc;
        }
        lassert(() => excludedDoc + 1 === denseBuffer.length() || denseBuffer.nextSetBit(excludedDoc + 1) === DocIdSetIterator.NO_MORE_DOCS);
        this.sets[this.currentBlock] = new NotDocIdSet(BLOCK_SIZE, new ShortArrayDocIdSet(excludedDocs));
      } else {
        // Neither sparse nor super dense, use a fixed bit set
        this.sets[this.currentBlock] = new BitDocIdSet(denseBuffer, this.currentBlockCardinality);
      }
      this.denseBuffer = null;
    }

    this.cardinality += this.currentBlockCardinality;
    this.denseBuffer = null;
    this.currentBlockCardinality = 0;
  }

  /** Add a new doc-id to this builder. NOTE: doc ids must be added in order. */
  add(docIdOrDisi: number | DocIdSetIterator): this {
    if (typeof docIdOrDisi !== "number") {
      const disi = docIdOrDisi;
      for (let doc = disi.nextDoc(); doc !== DocIdSetIterator.NO_MORE_DOCS; doc = disi.nextDoc()) {
        this.add(doc);
      }
      return this;
    }
    const docId = docIdOrDisi;
    if (docId <= this.lastDocId) {
      throw new IllegalArgumentException("Doc ids must be added in-order, got " + docId + " which is <= lastDocID=" + this.lastDocId);
    }
    const block = docId >>> 16;
    if (block !== this.currentBlock) {
      // we went to a different block, let's flush what we buffered and start from fresh
      this.flush();
      this.currentBlock = block;
    }

    if (this.currentBlockCardinality < MAX_ARRAY_LENGTH) {
      this.buffer[this.currentBlockCardinality] = docId;
    } else {
      if (this.denseBuffer === null) {
        // the buffer is full, let's move to a fixed bit set
        const numBits = Math.min(1 << 16, this.maxDoc - (block << 16));
        this.denseBuffer = new FixedBitSet(numBits);
        for (const doc of this.buffer) {
          this.denseBuffer.set(doc & 0xffff);
        }
      }
      this.denseBuffer.set(docId & 0xffff);
    }

    this.lastDocId = docId;
    this.currentBlockCardinality += 1;
    return this;
  }

  /** Build an instance. */
  build(): RoaringDocIdSet {
    this.flush();
    return new RoaringDocIdSet(this.sets, this.cardinality);
  }
}

/** {@link DocIdSet} implementation inspired from http://roaringbitmap.org/ */
export class RoaringDocIdSet extends DocIdSet {
  /** A builder of {@link RoaringDocIdSet}s. */
  static readonly Builder = RoaringDocIdSetBuilder;

  /** A builder of {@link RoaringDocIdSet}s. */
  private readonly docIdSets: Array<DocIdSet | null>;
  private readonly cardinality_: number;
  private readonly ramBytesUsed_: number;

  /** @internal use {@link RoaringDocIdSetBuilder} */
  constructor(docIdSets: Array<DocIdSet | null>, cardinality: number) {
    super();
    this.docIdSets = docIdSets;
    let ramBytesUsed = BASE_RAM_BYTES_USED + RamUsageEstimator.shallowSizeOf(docIdSets);
    for (const set of this.docIdSets) {
      if (set !== null) {
        ramBytesUsed += set.ramBytesUsed();
      }
    }
    this.ramBytesUsed_ = ramBytesUsed;
    this.cardinality_ = cardinality;
  }

  override isCacheable(): boolean {
    return true;
  }

  ramBytesUsed(): number {
    return this.ramBytesUsed_;
  }

  iterator(): DocIdSetIterator | null {
    if (this.cardinality_ === 0) {
      return null;
    }
    return new RoaringIterator(this.docIdSets, this.cardinality_);
  }

  /** Return the exact number of documents that are contained in this set. */
  cardinality(): number {
    return this.cardinality_;
  }

  override toString(): string {
    return "RoaringDocIdSet(cardinality=" + this.cardinality_ + ")";
  }
}

class ShortArrayDocIdSet extends DocIdSet {
  private readonly docIDs: Uint16Array;

  constructor(docIDs: Uint16Array) {
    super();
    this.docIDs = docIDs;
  }

  ramBytesUsed(): number {
    return SHORT_ARRAY_BASE_RAM_BYTES_USED + RamUsageEstimator.sizeOf(this.docIDs);
  }

  iterator(): DocIdSetIterator {
    const docIDs = this.docIDs;
    return new (class extends DocIdSetIterator {
      i = -1; // this is the index of the current document in the array
      doc = -1;

      nextDoc(): number {
        if (++this.i >= docIDs.length) {
          return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
        }
        return (this.doc = docIDs[this.i]!);
      }

      docID(): number {
        return this.doc;
      }

      cost(): number {
        return docIDs.length;
      }

      advance(target: number): number {
        // binary search
        let lo = this.i + 1;
        let hi = docIDs.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >>> 1;
          const midDoc = docIDs[mid]!;
          if (midDoc < target) {
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        if (lo === docIDs.length) {
          this.i = docIDs.length;
          return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
        } else {
          this.i = lo;
          return (this.doc = docIDs[this.i]!);
        }
      }
    })();
  }
}

class RoaringIterator extends DocIdSetIterator {
  private block = -1;
  private sub: DocIdSetIterator | null = DocIdSetIterator.empty();
  private doc = -1;

  constructor(
    private readonly docIdSets: Array<DocIdSet | null>,
    private readonly cardinality: number,
  ) {
    super();
  }

  docID(): number {
    return this.doc;
  }

  nextDoc(): number {
    const subNext = (this.sub as DocIdSetIterator).nextDoc();
    if (subNext === DocIdSetIterator.NO_MORE_DOCS) {
      return this.firstDocFromNextBlock();
    }
    return (this.doc = (this.block << 16) | subNext);
  }

  advance(target: number): number {
    const targetBlock = target >>> 16;
    if (targetBlock !== this.block) {
      this.block = targetBlock;
      if (this.block >= this.docIdSets.length) {
        this.sub = null;
        return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
      }
      if (this.docIdSets[this.block] === null) {
        return this.firstDocFromNextBlock();
      }
      this.sub = (this.docIdSets[this.block] as DocIdSet).iterator();
    }
    const subNext = (this.sub as DocIdSetIterator).advance(target & 0xffff);
    if (subNext === DocIdSetIterator.NO_MORE_DOCS) {
      return this.firstDocFromNextBlock();
    }
    return (this.doc = (this.block << 16) | subNext);
  }

  private firstDocFromNextBlock(): number {
    while (true) {
      this.block += 1;
      if (this.block >= this.docIdSets.length) {
        this.sub = null;
        return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
      } else if (this.docIdSets[this.block] !== null) {
        this.sub = (this.docIdSets[this.block] as DocIdSet).iterator();
        const subNext = (this.sub as DocIdSetIterator).nextDoc();
        lassert(() => subNext !== DocIdSetIterator.NO_MORE_DOCS);
        return (this.doc = (this.block << 16) | subNext);
      }
    }
  }

  cost(): number {
    return this.cardinality;
  }
}
