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

// Port of org.apache.lucene.search.DocTermOrdsRangeFilter (Lucene 5.2.1).
// Deviation: the anonymous subclass is the module-level BytesRefDocTermOrdsRangeFilter (class identity matters for equals).

import { DocValues } from "../index/DocValues.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { SortedSetDocValues } from "../index/SortedSetDocValues.js";
import { lassert } from "../util/assertions.js";
import type { Bits } from "../util/Bits.js";
import type { BytesRef } from "../util/BytesRef.js";
import { javaStringHashCode } from "../util/JavaNumbers.js";
import type { DocIdSet } from "./DocIdSet.js";
import { DocValuesDocIdSet } from "./DocValuesDocIdSet.js";
import { Filter } from "./Filter.js";

/** A range filter built on top of a cached multi-valued term field (in {@link FieldCache}). */
export abstract class DocTermOrdsRangeFilter extends Filter {
  protected readonly field: string;
  protected readonly lowerVal: BytesRef | null;
  protected readonly upperVal: BytesRef | null;
  protected readonly includeLower: boolean;
  protected readonly includeUpper: boolean;

  protected constructor(field: string, lowerVal: BytesRef | null, upperVal: BytesRef | null, includeLower: boolean, includeUpper: boolean) {
    super();
    this.field = field;
    this.lowerVal = lowerVal;
    this.upperVal = upperVal;
    this.includeLower = includeLower;
    this.includeUpper = includeUpper;
  }

  /** This method is implemented for each data type */
  abstract override getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null;

  /** Creates a BytesRef range filter using {@link SortedSetDocValues#lookupTerm(BytesRef)}. */
  static newBytesRefRange(field: string, lowerVal: BytesRef | null, upperVal: BytesRef | null, includeLower: boolean, includeUpper: boolean): DocTermOrdsRangeFilter {
    return new BytesRefDocTermOrdsRangeFilter(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  override toStringField(_defaultField: string): string {
    let sb = this.field + ":";
    sb += this.includeLower ? "[" : "{";
    sb += this.lowerVal === null ? "*" : this.lowerVal.toString();
    sb += " TO ";
    sb += this.upperVal === null ? "*" : this.upperVal.toString();
    sb += this.includeUpper ? "]" : "}";
    return sb;
  }

  override equals(o: unknown): boolean {
    if (this === o) return true;
    if (super.equals(o) === false) return false;
    const other = o as DocTermOrdsRangeFilter;
    if (this.field !== other.field || this.includeLower !== other.includeLower || this.includeUpper !== other.includeUpper) {
      return false;
    }
    if (this.lowerVal !== null ? !this.lowerVal.equals(other.lowerVal) : other.lowerVal !== null) return false;
    if (this.upperVal !== null ? !this.upperVal.equals(other.upperVal) : other.upperVal !== null) return false;
    return true;
  }

  override hashCode(): number {
    let h = super.hashCode();
    h = (Math.imul(31, h) + javaStringHashCode(this.field)) | 0;
    h ^= this.lowerVal !== null ? this.lowerVal.hashCode() : 550356204;
    h = (h << 1) | (h >>> 31); // rotate to distinguish lower from upper
    h ^= this.upperVal !== null ? this.upperVal.hashCode() : -1674416163;
    h ^= (this.includeLower ? 1549299360 : -365038026) ^ (this.includeUpper ? 1721088258 : 1948649653);
    return h | 0;
  }

  /** Returns the field name for this query */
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

  /** Returns the lower value of this range filter */
  getLowerVal(): BytesRef | null {
    return this.lowerVal;
  }

  /** Returns the upper value of this range filter */
  getUpperVal(): BytesRef | null {
    return this.upperVal;
  }
}

class BytesRefDocTermOrdsRangeFilter extends DocTermOrdsRangeFilter {
  constructor(field: string, lowerVal: BytesRef | null, upperVal: BytesRef | null, includeLower: boolean, includeUpper: boolean) {
    super(field, lowerVal, upperVal, includeLower, includeUpper);
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    const docTermOrds = DocValues.getSortedSet(context.reader(), this.field);
    const lowerPoint = this.lowerVal === null ? -1 : docTermOrds.lookupTerm(this.lowerVal);
    const upperPoint = this.upperVal === null ? -1 : docTermOrds.lookupTerm(this.upperVal);

    let inclusiveLowerPoint: number;
    let inclusiveUpperPoint: number;

    // Hints:
    // * set the lower bound to 0 if lowerVal == null
    // * set the upper bound to Long.MAX_VALUE if upperVal == null
    // * a lower bound < 0 can only happen if lowerVal was not found
    if (lowerPoint === -1 && this.lowerVal === null) {
      inclusiveLowerPoint = 0;
    } else if (this.includeLower && lowerPoint >= 0) {
      inclusiveLowerPoint = lowerPoint;
    } else if (lowerPoint >= 0) {
      inclusiveLowerPoint = lowerPoint + 1;
    } else {
      inclusiveLowerPoint = Math.max(0, -lowerPoint - 1);
    }

    if (upperPoint === -1 && this.upperVal === null) {
      inclusiveUpperPoint = Number.MAX_SAFE_INTEGER; // Long.MAX_VALUE: ords never get near it
    } else if (this.includeUpper && upperPoint >= 0) {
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
        docTermOrds.setDocument(doc);
        let ord: number;
        while ((ord = docTermOrds.nextOrd()) !== SortedSetDocValues.NO_MORE_ORDS) {
          if (ord > inclusiveUpperPoint) {
            return false;
          } else if (ord >= inclusiveLowerPoint) {
            return true;
          }
        }
        return false;
      }
    })();
  }
}
