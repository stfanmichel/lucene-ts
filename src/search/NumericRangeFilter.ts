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

// Port of org.apache.lucene.search.NumericRangeFilter (Lucene 5.2.1).
// Deviation: Java's overloaded factories (with/without precisionStep) forward the arguments to NumericRangeQuery's factories unchanged;
// Long values are bigints, Integer/Float/Double are numbers.

import { MultiTermQueryWrapperFilter } from "./MultiTermQueryWrapperFilter.js";
import { NumericRangeQuery } from "./NumericRangeQuery.js";

/** A {@link Filter} that only accepts numeric values within a specified range. */
export class NumericRangeFilter extends MultiTermQueryWrapperFilter<NumericRangeQuery> {
  private constructor(query: NumericRangeQuery) {
    super(query);
  }

  /** Factory that creates a NumericRangeFilter, that filters a long range using the given precisionStep (optional). */
  static newLongRange(field: string, min: bigint | null, max: bigint | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeFilter;
  static newLongRange(field: string, precisionStep: number, min: bigint | null, max: bigint | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeFilter;
  static newLongRange(...args: unknown[]): NumericRangeFilter {
    return new NumericRangeFilter((NumericRangeQuery.newLongRange as (...a: unknown[]) => NumericRangeQuery)(...args));
  }

  /** Factory that creates a NumericRangeFilter, that filters a int range using the given precisionStep (optional). */
  static newIntRange(field: string, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeFilter;
  static newIntRange(field: string, precisionStep: number, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeFilter;
  static newIntRange(...args: unknown[]): NumericRangeFilter {
    return new NumericRangeFilter((NumericRangeQuery.newIntRange as (...a: unknown[]) => NumericRangeQuery)(...args));
  }

  /** Factory that creates a NumericRangeFilter, that filters a double range using the given precisionStep (optional). */
  static newDoubleRange(field: string, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeFilter;
  static newDoubleRange(field: string, precisionStep: number, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeFilter;
  static newDoubleRange(...args: unknown[]): NumericRangeFilter {
    return new NumericRangeFilter((NumericRangeQuery.newDoubleRange as (...a: unknown[]) => NumericRangeQuery)(...args));
  }

  /** Factory that creates a NumericRangeFilter, that filters a float range using the given precisionStep (optional). */
  static newFloatRange(field: string, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeFilter;
  static newFloatRange(field: string, precisionStep: number, min: number | null, max: number | null, minInclusive: boolean, maxInclusive: boolean): NumericRangeFilter;
  static newFloatRange(...args: unknown[]): NumericRangeFilter {
    return new NumericRangeFilter((NumericRangeQuery.newFloatRange as (...a: unknown[]) => NumericRangeQuery)(...args));
  }

  /** Returns <code>true</code> if the lower endpoint is inclusive */
  includesMin(): boolean {
    return this.query.includesMin();
  }

  /** Returns <code>true</code> if the upper endpoint is inclusive */
  includesMax(): boolean {
    return this.query.includesMax();
  }

  /** Returns the lower value of this range filter */
  getMin(): number | bigint | null {
    return this.query.getMin();
  }

  /** Returns the upper value of this range filter */
  getMax(): number | bigint | null {
    return this.query.getMax();
  }

  /** Returns the precision step. */
  getPrecisionStep(): number {
    return this.query.getPrecisionStep();
  }
}
