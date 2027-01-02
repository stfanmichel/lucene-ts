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

// Port of org.apache.lucene.util.NotDocIdSet (Lucene 5.2.1).
// BASE_RAM_BYTES_USED = shallowSizeOfInstance on a 64-bit JVM with compressed oops: 12 (header) + 4 (maxDoc) + 4 (in) = 20 -> 24.

import { DocIdSet } from "../search/DocIdSet.js";
import { DocIdSetIterator } from "../search/DocIdSetIterator.js";
import type { Bits } from "./Bits.js";
import { RamUsageEstimator } from "./RamUsageEstimator.js";

const BASE_RAM_BYTES_USED = RamUsageEstimator.alignObjectSize(12 + 4 + 4);

/** This {@link DocIdSet} encodes the negation of another {@link DocIdSet}. It is cacheable and supports random-access if the underlying set is cacheable and supports random-access. */
export class NotDocIdSet extends DocIdSet {
  private readonly maxDoc: number;
  private readonly in_: DocIdSet;

  /** Sole constructor. */
  constructor(maxDoc: number, in_: DocIdSet) {
    super();
    this.maxDoc = maxDoc;
    this.in_ = in_;
  }

  override isCacheable(): boolean {
    return this.in_.isCacheable();
  }

  override bits(): Bits | null {
    const inBits = this.in_.bits();
    if (inBits === null) {
      return null;
    }
    return new (class implements Bits {
      get(index: number): boolean {
        return !inBits.get(index);
      }
      length(): number {
        return inBits.length();
      }
    })();
  }

  ramBytesUsed(): number {
    return BASE_RAM_BYTES_USED + this.in_.ramBytesUsed();
  }

  iterator(): DocIdSetIterator {
    const inIterator = this.in_.iterator() as DocIdSetIterator;
    const maxDoc = this.maxDoc;
    return new (class extends DocIdSetIterator {
      doc = -1;
      nextSkippedDoc = -1;

      nextDoc(): number {
        return this.advance(this.doc + 1);
      }

      advance(target: number): number {
        this.doc = target;
        if (this.doc > this.nextSkippedDoc) {
          this.nextSkippedDoc = inIterator.advance(this.doc);
        }
        while (true) {
          if (this.doc >= maxDoc) {
            return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
          }
          if (this.doc !== this.nextSkippedDoc) {
            return this.doc;
          }
          this.doc += 1;
          this.nextSkippedDoc = inIterator.nextDoc();
        }
      }

      docID(): number {
        return this.doc;
      }

      cost(): number {
        return maxDoc;
      }
    })();
  }
}
