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

// Port of org.apache.lucene.search.SortedNumericSelector (Lucene 5.2.1). Java long values are bigints.
// Deviation: the Java enum Type is a string-valued TS enum (so that toString() prints the name); SortedNumericSelector.Type is the same enum.

import { IllegalArgumentException } from "../errors.js";
import { DocValues } from "../index/DocValues.js";
import { NumericDocValues } from "../index/NumericDocValues.js";
import type { SortedNumericDocValues } from "../index/SortedNumericDocValues.js";
import { NumericUtils } from "../util/NumericUtils.js";
import { SortFieldType } from "./SortField.js";

/** Selects a value from the document's list to use as the representative value */
export enum SortedNumericSelectorType {
  /** Selects the minimum value in the set */
  MIN = "MIN",
  /** Selects the maximum value in the set */
  MAX = "MAX",
}

class MinValue extends NumericDocValues {
  constructor(private readonly in_: SortedNumericDocValues) {
    super();
  }

  get(docID: number): bigint {
    this.in_.setDocument(docID);
    if (this.in_.count() === 0) {
      return 0n; // missing
    } else {
      return this.in_.valueAt(0);
    }
  }
}

class MaxValue extends NumericDocValues {
  constructor(private readonly in_: SortedNumericDocValues) {
    super();
  }

  get(docID: number): bigint {
    this.in_.setDocument(docID);
    const count = this.in_.count();
    if (count === 0) {
      return 0n; // missing
    } else {
      return this.in_.valueAt(count - 1);
    }
  }
}

class FloatView extends NumericDocValues {
  constructor(private readonly view: NumericDocValues) {
    super();
  }

  get(docID: number): bigint {
    return BigInt(NumericUtils.sortableFloatBits(Number(BigInt.asIntN(32, this.view.get(docID)))));
  }
}

class DoubleView extends NumericDocValues {
  constructor(private readonly view: NumericDocValues) {
    super();
  }

  get(docID: number): bigint {
    return NumericUtils.sortableDoubleBits(this.view.get(docID));
  }
}

/** Selects a single value from the values of a document's SortedNumericDocValues field. */
export const SortedNumericSelector = {
  Type: SortedNumericSelectorType,

  /** Wraps a multi-valued SortedNumericDocValues as a single-valued view, using the specified selector and numeric type. */
  wrap(sortedNumeric: SortedNumericDocValues, selector: SortedNumericSelectorType, numericType: SortFieldType): NumericDocValues {
    if (numericType !== SortFieldType.INT && numericType !== SortFieldType.LONG && numericType !== SortFieldType.FLOAT && numericType !== SortFieldType.DOUBLE) {
      throw new IllegalArgumentException("numericType must be a numeric type");
    }
    let view: NumericDocValues;
    const singleton = DocValues.unwrapSingleton(sortedNumeric);
    if (singleton !== null) {
      view = singleton;
    } else {
      switch (selector) {
        case SortedNumericSelectorType.MIN:
          view = new MinValue(sortedNumeric);
          break;
        case SortedNumericSelectorType.MAX:
          view = new MaxValue(sortedNumeric);
          break;
        default:
          throw new Error("AssertionError");
      }
    }

    // undo the numericutils sortability
    switch (numericType) {
      case SortFieldType.FLOAT:
        return new FloatView(view);
      case SortFieldType.DOUBLE:
        return new DoubleView(view);
      default:
        return view;
    }
  },
} as const;
