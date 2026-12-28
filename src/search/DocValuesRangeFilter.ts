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

// Port of org.apache.lucene.search.DocValuesRangeFilter (Lucene 5.2.1).
// Deviations: the generic anonymous subclasses are module-level classes (class identity matters for equals);
// T is string | BytesRef | number (Integer, Float, Double) | bigint (Long), the Java boxed Float/Double keep their own toString/hashCode/equals semantics.

import { DocValues } from "../index/DocValues.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { lassert } from "../util/assertions.js";
import type { Bits } from "../util/Bits.js";
import { BytesRef } from "../util/BytesRef.js";
import { Double, Float, javaStringHashCode } from "../util/JavaNumbers.js";
import { NumericUtils } from "../util/NumericUtils.js";
import type { DocIdSet } from "./DocIdSet.js";
import { DocValuesDocIdSet } from "./DocValuesDocIdSet.js";
import { Filter } from "./Filter.js";

const INT_MAX = 2147483647;
const INT_MIN = -2147483648;
const LONG_MIN = -(1n << 63n);
const LONG_MAX = (1n << 63n) - 1n;

type RangeVal = string | BytesRef | number | bigint;
type Kind = "string" | "bytes" | "int" | "long" | "float" | "double";

function valToString(kind: Kind, v: RangeVal): string {
  switch (kind) {
    case "float":
      return Float.toString(v as number);
    case "double":
      return Double.toString(v as number);
    default:
      return String(v);
  }
}

function valHash(kind: Kind, v: RangeVal): number {
  switch (kind) {
    case "string":
      return javaStringHashCode(v as string);
    case "bytes":
      return (v as BytesRef).hashCode();
    case "int":
      return v as number;
    case "long": {
      const x = BigInt.asUintN(64, v as bigint);
      return Number(BigInt.asIntN(32, x ^ (x >> 32n)));
    }
    case "float":
      return Float.floatToIntBits(v as number);
    case "double": {
      const x = BigInt.asUintN(64, Double.doubleToLongBits(v as number));
      return Number(BigInt.asIntN(32, x ^ (x >> 32n)));
    }
  }
}

function valEquals(a: RangeVal, b: RangeVal | null): boolean {
  if (b === null) return false;
  if (a instanceof BytesRef) return b instanceof BytesRef && a.equals(b);
  return Object.is(a, b);
}

/** A range filter built on top of numeric doc values field (from {@link org.apache.lucene.index.LeafReader#getNumericDocValues(String)}) or a string doc values field. */
export abstract class DocValuesRangeFilter<T extends RangeVal> extends Filter {
  protected readonly field: string;
  protected readonly lowerVal: T | null;
  protected readonly upperVal: T | null;
  protected readonly includeLower: boolean;
  protected readonly includeUpper: boolean;
  private readonly kind: Kind;

  protected constructor(kind: Kind, field: string, lowerVal: T | null, upperVal: T | null, includeLower: boolean, includeUpper: boolean) {
    super();
    this.kind = kind;
    this.field = field;
    this.lowerVal = lowerVal;
    this.upperVal = upperVal;
    this.includeLower = includeLower;
    this.includeUpper = includeUpper;
  }

  /** This method is implemented for each data type */
  abstract override getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null;

  /** Creates a string range filter using {@link SortedDocValues#lookupTerm(BytesRef)}. */
  static newStringRange(field: string, lowerVal: string | null, upperVal: string | null, includeLower: boolean, includeUpper: boolean): DocValuesRangeFilter<string> {
    return new StringRangeFilter(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  /** Creates a BytesRef range filter using {@link SortedDocValues#lookupTerm(BytesRef)}. */
  static newBytesRefRange(field: string, lowerVal: BytesRef | null, upperVal: BytesRef | null, includeLower: boolean, includeUpper: boolean): DocValuesRangeFilter<BytesRef> {
    return new BytesRefRangeFilter(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  /** Creates a numeric range filter using {@link LeafReader#getNumericDocValues(String)}. */
  static newIntRange(field: string, lowerVal: number | null, upperVal: number | null, includeLower: boolean, includeUpper: boolean): DocValuesRangeFilter<number> {
    return new IntRangeFilter(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  /** Creates a numeric range filter using {@link LeafReader#getNumericDocValues(String)}. Long values are bigints. */
  static newLongRange(field: string, lowerVal: bigint | null, upperVal: bigint | null, includeLower: boolean, includeUpper: boolean): DocValuesRangeFilter<bigint> {
    return new LongRangeFilter(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  /** Creates a numeric range filter using {@link LeafReader#getNumericDocValues(String)}. */
  static newFloatRange(field: string, lowerVal: number | null, upperVal: number | null, includeLower: boolean, includeUpper: boolean): DocValuesRangeFilter<number> {
    return new FloatRangeFilter(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  /** Creates a numeric range filter using {@link LeafReader#getNumericDocValues(String)}. */
  static newDoubleRange(field: string, lowerVal: number | null, upperVal: number | null, includeLower: boolean, includeUpper: boolean): DocValuesRangeFilter<number> {
    return new DoubleRangeFilter(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  override toStringField(_defaultField: string): string {
    let sb = this.field + ":";
    sb += this.includeLower ? "[" : "{";
    sb += this.lowerVal === null ? "*" : valToString(this.kind, this.lowerVal);
    sb += " TO ";
    sb += this.upperVal === null ? "*" : valToString(this.kind, this.upperVal);
    sb += this.includeUpper ? "]" : "}";
    return sb;
  }

  override equals(o: unknown): boolean {
    if (this === o) return true;
    if (super.equals(o) === false) return false;
    const other = o as DocValuesRangeFilter<RangeVal>;
    if (this.field !== other.field || this.includeLower !== other.includeLower || this.includeUpper !== other.includeUpper) {
      return false;
    }
    if (this.lowerVal !== null ? !valEquals(this.lowerVal, other.lowerVal) : other.lowerVal !== null) return false;
    if (this.upperVal !== null ? !valEquals(this.upperVal, other.upperVal) : other.upperVal !== null) return false;
    return true;
  }

  override hashCode(): number {
    let h = super.hashCode();
    h = (Math.imul(31, h) + javaStringHashCode(this.field)) | 0;
    h ^= this.lowerVal !== null ? valHash(this.kind, this.lowerVal) : 550356204;
    h = (h << 1) | (h >>> 31); // rotate to distinguish lower from upper
    h ^= this.upperVal !== null ? valHash(this.kind, this.upperVal) : -1674416163;
    h ^= (this.includeLower ? 1549299360 : -365038026) ^ (this.includeUpper ? 1721088258 : 1948649653);
    return h | 0;
  }

  /** Returns the field name for this filter */
  getField(): string {
    return this.field;
  }

  /** Returns <code>true</code> if the lower endpoint is inclusive */
  includesLower(): boolean {
    return this.includeLower;
  }

  /** Returns <code>true</code> if the upper endpoint is inclusive */
  includesUpper(): boolean {
    return this.includeUpper;
  }

  /** Returns the current lower value */
  getLowerVal(): T | null {
    return this.lowerVal;
  }

  /** Returns the current upper value */
  getUpperVal(): T | null {
    return this.upperVal;
  }
}

/** Shared by the String and BytesRef variants: both use SortedDocValues ordinals. */
function sortedRange(
  context: LeafReaderContext,
  acceptDocs: Bits | null,
  field: string,
  lowerVal: BytesRef | null,
  upperVal: BytesRef | null,
  includeLower: boolean,
  includeUpper: boolean,
): DocIdSet | null {
  const fcsi = DocValues.getSorted(context.reader(), field);
  const lowerPoint = lowerVal === null ? -1 : fcsi.lookupTerm(lowerVal);
  const upperPoint = upperVal === null ? -1 : fcsi.lookupTerm(upperVal);

  let inclusiveLowerPoint: number;
  let inclusiveUpperPoint: number;

  // Hints:
  // * set the lower bound to 0 if lowerVal == null
  // * set the upper bound to Integer.MAX_VALUE if upperVal == null
  // * a lower bound < 0 can only happen if lowerVal was not found
  if (lowerPoint === -1 && lowerVal === null) {
    inclusiveLowerPoint = 0;
  } else if (includeLower && lowerPoint >= 0) {
    inclusiveLowerPoint = lowerPoint;
  } else if (lowerPoint >= 0) {
    inclusiveLowerPoint = lowerPoint + 1;
  } else {
    inclusiveLowerPoint = Math.max(0, -lowerPoint - 1);
  }

  if (upperPoint === -1 && upperVal === null) {
    inclusiveUpperPoint = INT_MAX;
  } else if (includeUpper && upperPoint >= 0) {
    inclusiveUpperPoint = upperPoint;
  } else if (upperPoint >= 0) {
    inclusiveUpperPoint = upperPoint - 1;
  } else {
    inclusiveUpperPoint = -upperPoint - 2;
  }

  if (inclusiveUpperPoint < 0 || inclusiveLowerPoint > inclusiveUpperPoint) {
    return null;
  }

  lassert(() => inclusiveLowerPoint >= 0 && inclusiveUpperPoint >= 0);

  return new (class extends DocValuesDocIdSet {
    constructor() {
      super(context.reader().maxDoc(), acceptDocs);
    }
    protected matchDoc(doc: number): boolean {
      const docOrd = fcsi.getOrd(doc);
      return docOrd >= inclusiveLowerPoint && docOrd <= inclusiveUpperPoint;
    }
  })();
}

class StringRangeFilter extends DocValuesRangeFilter<string> {
  constructor(field: string, lowerVal: string | null, upperVal: string | null, includeLower: boolean, includeUpper: boolean) {
    super("string", field, lowerVal, upperVal, includeLower, includeUpper);
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    return sortedRange(
      context,
      acceptDocs,
      this.field,
      this.lowerVal === null ? null : new BytesRef(this.lowerVal),
      this.upperVal === null ? null : new BytesRef(this.upperVal),
      this.includeLower,
      this.includeUpper,
    );
  }
}

class BytesRefRangeFilter extends DocValuesRangeFilter<BytesRef> {
  constructor(field: string, lowerVal: BytesRef | null, upperVal: BytesRef | null, includeLower: boolean, includeUpper: boolean) {
    super("bytes", field, lowerVal, upperVal, includeLower, includeUpper);
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    return sortedRange(context, acceptDocs, this.field, this.lowerVal, this.upperVal, this.includeLower, this.includeUpper);
  }
}

class IntRangeFilter extends DocValuesRangeFilter<number> {
  constructor(field: string, lowerVal: number | null, upperVal: number | null, includeLower: boolean, includeUpper: boolean) {
    super("int", field, lowerVal, upperVal, includeLower, includeUpper);
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    let inclusiveLowerPoint: number;
    let inclusiveUpperPoint: number;
    if (this.lowerVal !== null) {
      const i = this.lowerVal;
      if (!this.includeLower && i === INT_MAX) return null;
      inclusiveLowerPoint = this.includeLower ? i : i + 1;
    } else {
      inclusiveLowerPoint = INT_MIN;
    }
    if (this.upperVal !== null) {
      const i = this.upperVal;
      if (!this.includeUpper && i === INT_MIN) return null;
      inclusiveUpperPoint = this.includeUpper ? i : i - 1;
    } else {
      inclusiveUpperPoint = INT_MAX;
    }

    if (inclusiveLowerPoint > inclusiveUpperPoint) return null;

    const values = DocValues.getNumeric(context.reader(), this.field);
    return new (class extends DocValuesDocIdSet {
      constructor() {
        super(context.reader().maxDoc(), acceptDocs);
      }
      protected matchDoc(doc: number): boolean {
        const value = Number(BigInt.asIntN(32, values.get(doc)));
        return value >= inclusiveLowerPoint && value <= inclusiveUpperPoint;
      }
    })();
  }
}

class LongRangeFilter extends DocValuesRangeFilter<bigint> {
  constructor(field: string, lowerVal: bigint | null, upperVal: bigint | null, includeLower: boolean, includeUpper: boolean) {
    super("long", field, lowerVal, upperVal, includeLower, includeUpper);
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    let inclusiveLowerPoint: bigint;
    let inclusiveUpperPoint: bigint;
    if (this.lowerVal !== null) {
      const i = this.lowerVal;
      if (!this.includeLower && i === LONG_MAX) return null;
      inclusiveLowerPoint = this.includeLower ? i : i + 1n;
    } else {
      inclusiveLowerPoint = LONG_MIN;
    }
    if (this.upperVal !== null) {
      const i = this.upperVal;
      if (!this.includeUpper && i === LONG_MIN) return null;
      inclusiveUpperPoint = this.includeUpper ? i : i - 1n;
    } else {
      inclusiveUpperPoint = LONG_MAX;
    }

    if (inclusiveLowerPoint > inclusiveUpperPoint) return null;

    const values = DocValues.getNumeric(context.reader(), this.field);
    return new (class extends DocValuesDocIdSet {
      constructor() {
        super(context.reader().maxDoc(), acceptDocs);
      }
      protected matchDoc(doc: number): boolean {
        const value = values.get(doc);
        return value >= inclusiveLowerPoint && value <= inclusiveUpperPoint;
      }
    })();
  }
}

class FloatRangeFilter extends DocValuesRangeFilter<number> {
  constructor(field: string, lowerVal: number | null, upperVal: number | null, includeLower: boolean, includeUpper: boolean) {
    super("float", field, lowerVal, upperVal, includeLower, includeUpper);
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    // we transform the floating point numbers to sortable integers using NumericUtils to easier find the next bigger/lower value
    let inclusiveLowerPoint: number;
    let inclusiveUpperPoint: number;
    if (this.lowerVal !== null) {
      const f = Math.fround(this.lowerVal);
      if (!this.includeUpper && f > 0 && !Number.isFinite(f) && !Number.isNaN(f)) return null;
      const i = NumericUtils.floatToSortableInt(f);
      inclusiveLowerPoint = NumericUtils.sortableIntToFloat(this.includeLower ? i : (i + 1) | 0);
    } else {
      inclusiveLowerPoint = Number.NEGATIVE_INFINITY;
    }
    if (this.upperVal !== null) {
      const f = Math.fround(this.upperVal);
      if (!this.includeUpper && f < 0 && !Number.isFinite(f) && !Number.isNaN(f)) return null;
      const i = NumericUtils.floatToSortableInt(f);
      inclusiveUpperPoint = NumericUtils.sortableIntToFloat(this.includeUpper ? i : (i - 1) | 0);
    } else {
      inclusiveUpperPoint = Number.POSITIVE_INFINITY;
    }

    if (inclusiveLowerPoint > inclusiveUpperPoint) return null;

    const values = DocValues.getNumeric(context.reader(), this.field);
    return new (class extends DocValuesDocIdSet {
      constructor() {
        super(context.reader().maxDoc(), acceptDocs);
      }
      protected matchDoc(doc: number): boolean {
        const value = Float.intBitsToFloat(Number(BigInt.asIntN(32, values.get(doc))));
        return value >= inclusiveLowerPoint && value <= inclusiveUpperPoint;
      }
    })();
  }
}

class DoubleRangeFilter extends DocValuesRangeFilter<number> {
  constructor(field: string, lowerVal: number | null, upperVal: number | null, includeLower: boolean, includeUpper: boolean) {
    super("double", field, lowerVal, upperVal, includeLower, includeUpper);
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    // we transform the floating point numbers to sortable integers using NumericUtils to easier find the next bigger/lower value
    let inclusiveLowerPoint: number;
    let inclusiveUpperPoint: number;
    if (this.lowerVal !== null) {
      const f = this.lowerVal;
      if (!this.includeUpper && f > 0 && !Number.isFinite(f) && !Number.isNaN(f)) return null;
      const i = NumericUtils.doubleToSortableLong(f);
      inclusiveLowerPoint = NumericUtils.sortableLongToDouble(this.includeLower ? i : BigInt.asIntN(64, i + 1n));
    } else {
      inclusiveLowerPoint = Number.NEGATIVE_INFINITY;
    }
    if (this.upperVal !== null) {
      const f = this.upperVal;
      if (!this.includeUpper && f < 0 && !Number.isFinite(f) && !Number.isNaN(f)) return null;
      const i = NumericUtils.doubleToSortableLong(f);
      inclusiveUpperPoint = NumericUtils.sortableLongToDouble(this.includeUpper ? i : BigInt.asIntN(64, i - 1n));
    } else {
      inclusiveUpperPoint = Number.POSITIVE_INFINITY;
    }

    if (inclusiveLowerPoint > inclusiveUpperPoint) return null;

    const values = DocValues.getNumeric(context.reader(), this.field);
    return new (class extends DocValuesDocIdSet {
      constructor() {
        super(context.reader().maxDoc(), acceptDocs);
      }
      protected matchDoc(doc: number): boolean {
        const value = Double.longBitsToDouble(values.get(doc));
        return value >= inclusiveLowerPoint && value <= inclusiveUpperPoint;
      }
    })();
  }
}
