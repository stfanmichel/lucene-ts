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

// Port of org.apache.lucene.search.FilteredDocIdSet (Lucene 5.2.1).

import type { Accountable } from "../util/Accountable.js";
import type { Bits } from "../util/Bits.js";
import { RamUsageEstimator } from "../util/RamUsageEstimator.js";
import { DocIdSet } from "./DocIdSet.js";
import type { DocIdSetIterator } from "./DocIdSetIterator.js";
import { FilteredDocIdSetIterator } from "./FilteredDocIdSetIterator.js";

/** Abstract decorator class for a DocIdSet implementation that provides on-demand filtering/validation mechanism on a given DocIdSet. */
export abstract class FilteredDocIdSet extends DocIdSet {
  private readonly _innerSet: DocIdSet;

  /** Constructor. */
  constructor(innerSet: DocIdSet) {
    super();
    this._innerSet = innerSet;
  }

  /** Returns the wrapped {@link DocIdSet}. */
  getDelegate(): DocIdSet {
    return this._innerSet;
  }

  override isCacheable(): boolean {
    return this._innerSet.isCacheable();
  }

  ramBytesUsed(): number {
    return RamUsageEstimator.NUM_BYTES_OBJECT_REF + this._innerSet.ramBytesUsed();
  }

  override getChildResources(): readonly Accountable[] {
    return this._innerSet.getChildResources();
  }

  override bits(): Bits | null {
    const bits = this._innerSet.bits();
    const self = this;
    return bits === null
      ? null
      : {
          get(docid: number): boolean {
            return bits.get(docid) && self.match(docid);
          },
          length(): number {
            return bits.length();
          },
        };
  }

  /** Validation method to determine whether a docid should be in the result set. */
  protected abstract match(docid: number): boolean;

  iterator(): DocIdSetIterator | null {
    const iterator = this._innerSet.iterator();
    if (iterator === null) {
      return null;
    }
    const self = this;
    return new (class extends FilteredDocIdSetIterator {
      protected match(docid: number): boolean {
        return self.match(docid);
      }
    })(iterator);
  }
}
