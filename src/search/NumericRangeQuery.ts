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
// Port of org.apache.lucene.search.NumericRangeQuery (Lucene 5.2.1).
// Deviations: Java's generic Number is `bigint` for LONG and `number` for INT/FLOAT/DOUBLE (floats rounded with Math.fround);
// the static factory overloads (with / without precisionStep) dispatch on the argument count.

import { IllegalArgumentException, NullPointerException } from "../errors.js";
import { FieldTypeNumericType as NumericType } from "../document/FieldType.js";
import { AcceptStatus, FilteredTermsEnum } from "../index/FilteredTermsEnum.js";
import type { Terms } from "../index/Terms.js";
import { TermsEnum } from "../index/TermsEnum.js";
import { lassert } from "../util/assertions.js";
import type { AttributeSource } from "../util/AttributeSource.js";
import type { BytesRef } from "../util/BytesRef.js";
import { Double, Float, Long, doubleToString } from "../util/JavaNumbers.js";
import { IntRangeBuilder, LongRangeBuilder, NumericUtils } from "../util/NumericUtils.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { MultiTermQuery } from "./MultiTermQuery.js";

type Num = number | bigint;

const LONG_NEGATIVE_INFINITY = NumericUtils.doubleToSortableLong(Number.NEGATIVE_INFINITY);
const LONG_POSITIVE_INFINITY = NumericUtils.doubleToSortableLong(Number.POSITIVE_INFINITY);
const INT_NEGATIVE_INFINITY = NumericUtils.floatToSortableInt(Number.NEGATIVE_INFINITY);
const INT_POSITIVE_INFINITY = NumericUtils.floatToSortableInt(Number.POSITIVE_INFINITY);

function numHash(dataType: NumericType, v: Num): number {
  switch (dataType) {
    case NumericType.LONG: {
      const l = BigInt.asUintN(64, v as bigint);
      return Number(BigInt.asIntN(32, l ^ (l >> 32n)));
    }
    case NumericType.DOUBLE: {
      const l = BigInt.asUintN(64, Double.doubleToLongBits(v as number));
      return Number(BigInt.asIntN(32, l ^ (l >> 32n)));
    }
    case NumericType.FLOAT:
      return Float.floatToIntBits(v as number);
    default:
      return v as number;
  }
}

function numToString(dataType: NumericType, v: Num): string {
  switch (dataType) {
    case NumericType.LONG:
      return (v as bigint).toString();
    case NumericType.DOUBLE:
      return doubleToString(v as number);
    case NumericType.FLOAT:
      return Float.toString(v as number);
    default:
      return String(v);
  }
}

function numCompare(a: Num, b: Num): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function numEquals(dataType: NumericType, a: Num, b: Num): boolean {
  if (dataType === NumericType.DOUBLE || dataType === NumericType.FLOAT) return Object.is(a, b) || (Number.isNaN(a as number) && Number.isNaN(b as number));
  return a === b;
}

/**
 * A {@link Query} that matches numeric values within a specified range. To use this, you must first index the numeric values using {@link IntField}, {@link FloatField}, {@link LongField} or {@link DoubleField}.
 */
export class NumericRangeQuery extends MultiTermQuery {
  /** @internal */ readonly precisionStep: number;
  /** @internal */ readonly dataType: NumericType;
  /** @internal */ readonly min: Num | null;
  /** @internal */ readonly max: Num | null;
  /** @internal */ readonly minInclusive: boolean;
  /** @internal */ readonly maxInclusive: boolean;

  private constructor(field: string, precisionStep: number, dataType: NumericType, min: Num | null, max: Num | null, minInclusive: boolean, maxInclusive: boolean) {
    super(field);
    if (precisionStep < 1) throw new IllegalArgumentException("precisionStep must be >=1");
    this.precisionStep = precisionStep;
    if (dataType === null || dataType === undefined) throw new NullPointerException("NumericType must not be null");
    this.dataType = dataType;
    this.min = min;
    this.max = max;
    this.minInclusive = minInclusive;
    this.maxInclusive = maxInclusive;
  }

  private static make(type: NumericType, defaultStep: number, args: unknown[]): NumericRangeQuery {
    // (field, min, max, minInclusive, maxInclusive) or (field, precisionStep, min, max, minInclusive, maxInclusive)
    if (args.length === 6) {
      const [field, step, min, max, minInc, maxInc] = args as [string, number, Num | null, Num | null, boolean, boolean];
      return new NumericRangeQuery(field, step, type, NumericRangeQuery.norm(type, min), NumericRangeQuery.norm(type, max), minInc, maxInc);
    }
    const [field, min, max, minInc, maxInc] = args as [string, Num | null, Num | null, boolean, boolean];
    return new NumericRangeQuery(field, defaultStep, type, NumericRangeQuery.norm(type, min), NumericRangeQuery.norm(type, max), minInc, maxInc);
  }

  private static norm(type: NumericType, v: Num | null): Num | null {
    if (v === null || v === undefined) return null;
    if (type === NumericType.LONG) return BigInt.asIntN(64, BigInt(v));
    if (type === NumericType.FLOAT) return Math.fround(v as number);
    if (type === NumericType.INT) return Number(v) | 0;
    return Number(v);
  }

  /** Factory that creates a NumericRangeQuery, that queries a long range using the given precisionStep. */
  static newLongRange(field: string, min: bigint | null, max: bigint | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeQuery;
  static newLongRange(field: string, precisionStep: number, min: bigint | null, max: bigint | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeQuery;
  static newLongRange(...args: unknown[]): NumericRangeQuery {
    return NumericRangeQuery.make(NumericType.LONG, NumericUtils.PRECISION_STEP_DEFAULT, args);
  }

  /** Factory that creates a NumericRangeQuery, that queries a int range using the given precisionStep. */
  static newIntRange(field: string, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeQuery;
  static newIntRange(field: string, precisionStep: number, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeQuery;
  static newIntRange(...args: unknown[]): NumericRangeQuery {
    return NumericRangeQuery.make(NumericType.INT, NumericUtils.PRECISION_STEP_DEFAULT_32, args);
  }

  /** Factory that creates a NumericRangeQuery, that queries a double range using the given precisionStep. */
  static newDoubleRange(field: string, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeQuery;
  static newDoubleRange(field: string, precisionStep: number, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeQuery;
  static newDoubleRange(...args: unknown[]): NumericRangeQuery {
    return NumericRangeQuery.make(NumericType.DOUBLE, NumericUtils.PRECISION_STEP_DEFAULT, args);
  }

  /** Factory that creates a NumericRangeQuery, that queries a float range using the given precisionStep. */
  static newFloatRange(field: string, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeQuery;
  static newFloatRange(field: string, precisionStep: number, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeQuery;
  static newFloatRange(...args: unknown[]): NumericRangeQuery {
    return NumericRangeQuery.make(NumericType.FLOAT, NumericUtils.PRECISION_STEP_DEFAULT_32, args);
  }

  override getTermsEnum(terms: Terms, _atts: AttributeSource): TermsEnum {
    // very strict identity check for the range
    if (this.min !== null && this.max !== null && numCompare(this.min, this.max) > 0) {
      return TermsEnum.EMPTY;
    }
    return new NumericRangeTermsEnum(this, terms.iterator());
  }

  /** Returns <code>true</code> if the lower endpoint is inclusive */
  includesMin(): boolean {
    return this.minInclusive;
  }

  /** Returns <code>true</code> if the upper endpoint is inclusive */
  includesMax(): boolean {
    return this.maxInclusive;
  }

  /** Returns the lower value of this range query */
  getMin(): Num | null {
    return this.min;
  }

  /** Returns the upper value of this range query */
  getMax(): Num | null {
    return this.max;
  }

  /** Returns the precision step. */
  getPrecisionStep(): number {
    return this.precisionStep;
  }

  toStringField(field: string): string {
    let sb = "";
    if (this.getField() !== field) sb += this.getField() + ":";
    return (
      sb +
      (this.minInclusive ? "[" : "{") +
      (this.min === null ? "*" : numToString(this.dataType, this.min)) +
      " TO " +
      (this.max === null ? "*" : numToString(this.dataType, this.max)) +
      (this.maxInclusive ? "]" : "}") +
      ToStringUtils.boost(this.getBoost())
    );
  }

  override equals(o: unknown): boolean {
    if (o === this) return true;
    if (!super.equals(o)) return false;
    if (o instanceof NumericRangeQuery) {
      const q = o;
      const eq = (a: Num | null, b: Num | null): boolean => (a === null ? b === null : b !== null && numEquals(this.dataType, a, b));
      return eq(q.min, this.min) && eq(q.max, this.max) && this.minInclusive === q.minInclusive && this.maxInclusive === q.maxInclusive && this.precisionStep === q.precisionStep;
    }
    return false;
  }

  override hashCode(): number {
    let hash = super.hashCode();
    hash = (hash + (this.precisionStep ^ 0x64365465)) | 0;
    if (this.min !== null) hash = (hash + (numHash(this.dataType, this.min) ^ 0x14fa55fb)) | 0;
    if (this.max !== null) hash = (hash + (numHash(this.dataType, this.max) ^ 0x733fa5fe)) | 0;
    return (hash + ((this.minInclusive ? 1231 : 1237) ^ 0x14fa55fb) + ((this.maxInclusive ? 1231 : 1237) ^ 0x733fa5fe)) | 0;
  }
}

/** Subclass of FilteredTermsEnum for enumerating all terms that match the sub-ranges for trie range queries, using flex API. */
class NumericRangeTermsEnum extends FilteredTermsEnum {
  private currentLowerBound: BytesRef | null = null;
  private currentUpperBound: BytesRef | null = null;
  private readonly rangeBounds: BytesRef[] = [];
  private rangePos = 0;

  constructor(q: NumericRangeQuery, tenum: TermsEnum) {
    super(tenum);
    const rangeBounds = this.rangeBounds;
    const { dataType, min, max, minInclusive, maxInclusive, precisionStep } = q;
    switch (dataType) {
      case NumericType.LONG:
      case NumericType.DOUBLE: {
        // lower
        let minBound: bigint;
        if (dataType === NumericType.LONG) {
          minBound = min === null ? Long.MIN_VALUE : (min as bigint);
        } else {
          minBound = min === null ? LONG_NEGATIVE_INFINITY : NumericUtils.doubleToSortableLong(min as number);
        }
        if (!minInclusive && min !== null) {
          if (minBound === Long.MAX_VALUE) break;
          minBound++;
        }

        // upper
        let maxBound: bigint;
        if (dataType === NumericType.LONG) {
          maxBound = max === null ? Long.MAX_VALUE : (max as bigint);
        } else {
          maxBound = max === null ? LONG_POSITIVE_INFINITY : NumericUtils.doubleToSortableLong(max as number);
        }
        if (!maxInclusive && max !== null) {
          if (maxBound === Long.MIN_VALUE) break;
          maxBound--;
        }

        NumericUtils.splitLongRange(
          new (class extends LongRangeBuilder {
            override addRangeBytes(minPrefixCoded: BytesRef, maxPrefixCoded: BytesRef): void {
              rangeBounds.push(minPrefixCoded);
              rangeBounds.push(maxPrefixCoded);
            }
          })(),
          precisionStep,
          minBound,
          maxBound,
        );
        break;
      }

      case NumericType.INT:
      case NumericType.FLOAT: {
        // lower
        let minBound: number;
        if (dataType === NumericType.INT) {
          minBound = min === null ? -2147483648 : (min as number);
        } else {
          minBound = min === null ? INT_NEGATIVE_INFINITY : NumericUtils.floatToSortableInt(min as number);
        }
        if (!minInclusive && min !== null) {
          if (minBound === 2147483647) break;
          minBound++;
        }

        // upper
        let maxBound: number;
        if (dataType === NumericType.INT) {
          maxBound = max === null ? 2147483647 : (max as number);
        } else {
          maxBound = max === null ? INT_POSITIVE_INFINITY : NumericUtils.floatToSortableInt(max as number);
        }
        if (!maxInclusive && max !== null) {
          if (maxBound === -2147483648) break;
          maxBound--;
        }

        NumericUtils.splitIntRange(
          new (class extends IntRangeBuilder {
            override addRangeBytes(minPrefixCoded: BytesRef, maxPrefixCoded: BytesRef): void {
              rangeBounds.push(minPrefixCoded);
              rangeBounds.push(maxPrefixCoded);
            }
          })(),
          precisionStep,
          minBound,
          maxBound,
        );
        break;
      }

      default:
        // should never happen
        throw new IllegalArgumentException("Invalid NumericType");
    }
  }

  private remaining(): number {
    return this.rangeBounds.length - this.rangePos;
  }

  private nextRange(): void {
    lassert(() => this.remaining() % 2 === 0);
    this.currentLowerBound = this.rangeBounds[this.rangePos++]!;
    lassert(
      () => this.currentUpperBound === null || this.currentUpperBound.compareTo(this.currentLowerBound!) <= 0,
      "The current upper bound must be <= the new lower bound",
    );
    this.currentUpperBound = this.rangeBounds[this.rangePos++]!;
  }

  protected override nextSeekTerm(term: BytesRef | null): BytesRef | null {
    while (this.remaining() >= 2) {
      this.nextRange();

      // if the new upper bound is before the term parameter, the sub-range is never a hit
      if (term !== null && term.compareTo(this.currentUpperBound!) > 0) continue;
      // never seek backwards, so use current term if lower bound is smaller
      return term !== null && term.compareTo(this.currentLowerBound!) > 0 ? term : this.currentLowerBound;
    }

    // no more sub-range enums available
    lassert(() => this.remaining() === 0);
    this.currentLowerBound = this.currentUpperBound = null;
    return null;
  }

  protected accept(term: BytesRef): AcceptStatus {
    while (this.currentUpperBound === null || term.compareTo(this.currentUpperBound) > 0) {
      if (this.remaining() === 0) return AcceptStatus.END;
      // peek next sub-range, only seek if the current term is smaller than next lower bound
      if (term.compareTo(this.rangeBounds[this.rangePos]!) < 0) return AcceptStatus.NO_AND_SEEK;
      // step forward to next range without seeking, as next lower range bound is less or equal current term
      this.nextRange();
    }
    return AcceptStatus.YES;
  }
}
