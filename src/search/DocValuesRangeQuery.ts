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

// Port of org.apache.lucene.search.DocValuesRangeQuery (Lucene 5.2.1). Java long values are bigints.

import { IllegalStateException, NullPointerException } from "../errors.js";
import { DocValues } from "../index/DocValues.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { SortedSetDocValues } from "../index/SortedSetDocValues.js";
import type { Bits } from "../util/Bits.js";
import { BytesRef } from "../util/BytesRef.js";
import { Float, javaStringHashCode } from "../util/JavaNumbers.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { FieldValueQuery } from "./FieldValueQuery.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import { RandomAccessWeight } from "./RandomAccessWeight.js";
import type { Weight } from "./Weight.js";

const LONG_MIN = -(1n << 63n);
const LONG_MAX = (1n << 63n) - 1n;
const wrapLong = (x: bigint): bigint => BigInt.asIntN(64, x);

/** A range query that works on top of the doc values APIs. Such queries are usually slow since they do not use an inverted index. However, in the dense case where most documents match this query, it <b>might</b> be as fast or faster than a regular {@link NumericRangeQuery}. */
export class DocValuesRangeQuery extends Query {
  /** Create a new numeric range query on a numeric doc-values field. The field must has been indexed with either {@link DocValuesType#NUMERIC} or {@link DocValuesType#SORTED_NUMERIC} doc values. */
  static newLongRange(field: string, lowerVal: bigint | null, upperVal: bigint | null, includeLower: boolean, includeUpper: boolean): Query {
    return new DocValuesRangeQuery(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  /** Create a new range query on a SORTED or SORTED_SET doc-values field. The field must has been indexed with either {@link DocValuesType#SORTED} or {@link DocValuesType#SORTED_SET} doc values. */
  static newBytesRefRange(field: string, lowerVal: BytesRef | null, upperVal: BytesRef | null, includeLower: boolean, includeUpper: boolean): Query {
    return new DocValuesRangeQuery(field, DocValuesRangeQuery.deepCopyOf(lowerVal), DocValuesRangeQuery.deepCopyOf(upperVal), includeLower, includeUpper);
  }

  private static deepCopyOf(b: BytesRef | null): BytesRef | null {
    if (b === null) {
      return null;
    } else {
      return BytesRef.deepCopyOf(b);
    }
  }

  private readonly field: string;
  private readonly lowerVal: bigint | BytesRef | null;
  private readonly upperVal: bigint | BytesRef | null;
  private readonly includeLower: boolean;
  private readonly includeUpper: boolean;

  private constructor(field: string, lowerVal: bigint | BytesRef | null, upperVal: bigint | BytesRef | null, includeLower: boolean, includeUpper: boolean) {
    super();
    if (field === null || field === undefined) throw new NullPointerException();
    this.field = field;
    this.lowerVal = lowerVal;
    this.upperVal = upperVal;
    this.includeLower = includeLower;
    this.includeUpper = includeUpper;
  }

  private static valEquals(a: bigint | BytesRef | null, b: bigint | BytesRef | null): boolean {
    if (a === null || b === null) return a === b;
    if (typeof a === "bigint" || typeof b === "bigint") return a === b;
    return a.equals(b);
  }

  override equals(obj: unknown): boolean {
    if (obj instanceof DocValuesRangeQuery === false) {
      return false;
    }
    const that = obj as DocValuesRangeQuery;
    return (
      this.field === that.field &&
      DocValuesRangeQuery.valEquals(this.lowerVal, that.lowerVal) &&
      DocValuesRangeQuery.valEquals(this.upperVal, that.upperVal) &&
      this.includeLower === that.includeLower &&
      this.includeUpper === that.includeUpper &&
      super.equals(obj)
    );
  }

  private static valHash(v: bigint | BytesRef | null): number {
    if (v === null) return 0;
    if (typeof v === "bigint") return Number(BigInt.asIntN(32, v ^ (v >> 32n)));
    return v.hashCode();
  }

  override hashCode(): number {
    // Objects.hash(field, lowerVal, upperVal, includeLower, includeUpper, getBoost())
    let h = 1;
    const add = (x: number): void => {
      h = (Math.imul(31, h) + x) | 0;
    };
    add(javaStringHashCode(this.field));
    add(DocValuesRangeQuery.valHash(this.lowerVal));
    add(DocValuesRangeQuery.valHash(this.upperVal));
    add(this.includeLower ? 1231 : 1237);
    add(this.includeUpper ? 1231 : 1237);
    add(Float.floatToIntBits(this.getBoost()));
    return h;
  }

  toStringField(field: string): string {
    let sb = "";
    if (this.field === field === false) {
      sb += this.field + ":";
    }
    sb += this.includeLower ? "[" : "{";
    sb += this.lowerVal === null ? "*" : this.lowerVal.toString();
    sb += " TO ";
    sb += this.upperVal === null ? "*" : this.upperVal.toString();
    sb += this.includeUpper ? "]" : "}";
    sb += ToStringUtils.boost(this.getBoost());
    return sb;
  }

  override rewrite(_reader: IndexReader): Query {
    if (this.lowerVal === null && this.upperVal === null) {
      const rewritten = new FieldValueQuery(this.field);
      rewritten.setBoost(this.getBoost());
      return rewritten;
    }
    return this;
  }

  override createWeight(_searcher: IndexSearcher, _needsScores: boolean): Weight {
    if (this.lowerVal === null && this.upperVal === null) {
      throw new IllegalStateException("Both min and max values cannot be null, call rewrite first");
    }
    const { field, lowerVal, upperVal, includeLower, includeUpper } = this;
    return new (class extends RandomAccessWeight {
      constructor(q: Query) {
        super(q);
      }

      protected getMatchingDocs(context: LeafReaderContext): Bits | null {
        if (typeof lowerVal === "bigint" || typeof upperVal === "bigint") {
          const values = DocValues.getSortedNumeric(context.reader(), field);
          let min: bigint;
          if (lowerVal === null) {
            min = LONG_MIN;
          } else if (includeLower) {
            min = lowerVal as bigint;
          } else {
            min = wrapLong(1n + (lowerVal as bigint));
          }
          let max: bigint;
          if (upperVal === null) {
            max = LONG_MAX;
          } else if (includeUpper) {
            max = upperVal as bigint;
          } else {
            max = wrapLong(-1n + (upperVal as bigint));
          }
          if (min > max) {
            return null;
          }
          return {
            get(doc: number): boolean {
              values.setDocument(doc);
              const count = values.count();
              for (let i = 0; i < count; ++i) {
                const value = values.valueAt(i);
                if (value >= min && value <= max) {
                  return true;
                }
              }
              return false;
            },
            length(): number {
              return context.reader().maxDoc();
            },
          };
        } else if (lowerVal instanceof BytesRef || upperVal instanceof BytesRef) {
          const values = DocValues.getSortedSet(context.reader(), field);
          let minOrd: number;
          if (lowerVal === null) {
            minOrd = 0;
          } else {
            const ord = values.lookupTerm(lowerVal as BytesRef);
            if (ord < 0) {
              minOrd = -1 - ord;
            } else if (includeLower) {
              minOrd = ord;
            } else {
              minOrd = ord + 1;
            }
          }
          let maxOrd: number;
          if (upperVal === null) {
            maxOrd = values.getValueCount() - 1;
          } else {
            const ord = values.lookupTerm(upperVal as BytesRef);
            if (ord < 0) {
              maxOrd = -2 - ord;
            } else if (includeUpper) {
              maxOrd = ord;
            } else {
              maxOrd = ord - 1;
            }
          }
          if (minOrd > maxOrd) {
            return null;
          }
          return {
            get(doc: number): boolean {
              values.setDocument(doc);
              for (let ord = values.nextOrd(); ord !== SortedSetDocValues.NO_MORE_ORDS; ord = values.nextOrd()) {
                if (ord >= minOrd && ord <= maxOrd) {
                  return true;
                }
              }
              return false;
            },
            length(): number {
              return context.reader().maxDoc();
            },
          };
        } else {
          throw new Error("AssertionError");
        }
      }
    })(this);
  }
}
