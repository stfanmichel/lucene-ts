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

// Port of org.apache.lucene.search.SortedSetSelector (Lucene 5.2.1).
// Deviation: the Java enum Type is a string-valued TS enum (so that toString() prints the name); SortedSetSelector.Type is the same enum.

import { UnsupportedOperationException } from "../errors.js";
import { DocValues } from "../index/DocValues.js";
import { RandomAccessOrds } from "../index/RandomAccessOrds.js";
import { SortedDocValues } from "../index/SortedDocValues.js";
import type { SortedSetDocValues } from "../index/SortedSetDocValues.js";
import type { BytesRef } from "../util/BytesRef.js";

/** Selects a value from the document's set to use as the representative value */
export enum SortedSetSelectorType {
  /** Selects the minimum value in the set */
  MIN = "MIN",
  /** Selects the maximum value in the set */
  MAX = "MAX",
  /** Selects the middle value in the set. If the set has an even number of values, the lower of the middle two is chosen. */
  MIDDLE_MIN = "MIDDLE_MIN",
  /** Selects the middle value in the set. If the set has an even number of values, the higher of the middle two is chosen */
  MIDDLE_MAX = "MIDDLE_MAX",
}

class MinValue extends SortedDocValues {
  constructor(private readonly in_: SortedSetDocValues) {
    super();
  }

  getOrd(docID: number): number {
    this.in_.setDocument(docID);
    return this.in_.nextOrd();
  }

  lookupOrd(ord: number): BytesRef {
    return this.in_.lookupOrd(ord);
  }

  getValueCount(): number {
    return this.in_.getValueCount();
  }

  override lookupTerm(key: BytesRef): number {
    return this.in_.lookupTerm(key);
  }
}

/** Selects the ord at index f(cardinality) of the document's ords (f = last / (count-1)>>>1 / count>>>1). */
class RandomAccessValue extends SortedDocValues {
  constructor(
    private readonly in_: RandomAccessOrds,
    private readonly pick: (count: number) => number,
  ) {
    super();
  }

  getOrd(docID: number): number {
    this.in_.setDocument(docID);
    const count = this.in_.cardinality();
    if (count === 0) {
      return -1;
    } else {
      return this.in_.ordAt(this.pick(count));
    }
  }

  lookupOrd(ord: number): BytesRef {
    return this.in_.lookupOrd(ord);
  }

  getValueCount(): number {
    return this.in_.getValueCount();
  }

  override lookupTerm(key: BytesRef): number {
    return this.in_.lookupTerm(key);
  }
}

/** Selects a single value from the values of a document's SortedSetDocValues field. */
export const SortedSetSelector = {
  Type: SortedSetSelectorType,

  /** Wraps a multi-valued SortedSetDocValues as a single-valued view, using the specified selector. */
  wrap(sortedSet: SortedSetDocValues, selector: SortedSetSelectorType): SortedDocValues {
    if (sortedSet.getValueCount() >= 2147483647) {
      throw new UnsupportedOperationException("fields containing more than " + (2147483647 - 1) + " unique terms are unsupported");
    }

    const singleton = DocValues.unwrapSingleton(sortedSet);
    if (singleton !== null) {
      // singleton: just eliminate the doc/ord iteration
      return singleton;
    } else if (selector === SortedSetSelectorType.MIN) {
      return new MinValue(sortedSet);
    } else {
      if (sortedSet instanceof RandomAccessOrds === false) {
        throw new UnsupportedOperationException("codec does not support random access ordinals, cannot use selector: " + selector);
      }
      const randomOrds = sortedSet as RandomAccessOrds;
      switch (selector) {
        case SortedSetSelectorType.MAX:
          return new RandomAccessValue(randomOrds, (count) => count - 1);
        case SortedSetSelectorType.MIDDLE_MIN:
          return new RandomAccessValue(randomOrds, (count) => (count - 1) >>> 1);
        case SortedSetSelectorType.MIDDLE_MAX:
          return new RandomAccessValue(randomOrds, (count) => count >>> 1);
        default:
          throw new Error("AssertionError");
      }
    }
  },
} as const;
