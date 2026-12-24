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
// Port of org.apache.lucene.search.SortField (Lucene 5.2.1).
// Deviations: Java enum Type is a numeric TS enum (SortFieldType, also SortField.Type); missing values are number (int/float/double),
// bigint (long) or STRING_FIRST / STRING_LAST; the enum hashCode (identity in Java) is the ordinal.

import { IllegalArgumentException, IllegalStateException } from "../errors.js";
import { BytesRef } from "../util/BytesRef.js";
import type { Comparator } from "../util/Comparator.js";
import { javaStringHashCode } from "../util/JavaNumbers.js";
import {
  DocComparator,
  DoubleComparator,
  FieldComparator,
  FloatComparator,
  IntComparator,
  LongComparator,
  RelevanceComparator,
  TermOrdValComparator,
  TermValComparator,
} from "./FieldComparator.js";
import type { FieldComparatorSource } from "./FieldComparatorSource.js";
import type { IndexSearcher } from "./IndexSearcher.js";

/** Specifies the type of the terms to be sorted, or special types such as CUSTOM */
export enum SortFieldType {
  /** Sort by document score (relevance). Sort values are Float and higher values are at the front. */
  SCORE,
  /** Sort by document number (index order). Sort values are Integer and lower values are at the front. */
  DOC,
  /** Sort using term values as Strings. Sort values are String and lower values are at the front. */
  STRING,
  /** Sort using term values as encoded Integers. Sort values are Integer and lower values are at the front. */
  INT,
  /** Sort using term values as encoded Floats. Sort values are Float and lower values are at the front. */
  FLOAT,
  /** Sort using term values as encoded Longs. Sort values are Long and lower values are at the front. */
  LONG,
  /** Sort using term values as encoded Doubles. Sort values are Double and lower values are at the front. */
  DOUBLE,
  /** Sort using a custom Comparator. Sort values are any Comparable and sorting is done according to natural order. */
  CUSTOM,
  /** Sort using term values as Strings, but comparing by value (using String.compareTo) for all comparisons. */
  STRING_VAL,
  /** Sort use byte[] index values. */
  BYTES,
  /** Force rewriting of SortField using {@link SortField#rewrite(IndexSearcher)} before it can be used for sorting */
  REWRITEABLE,
}

/** Marker object for {@link SortField#STRING_FIRST} / {@link SortField#STRING_LAST}. */
class MissingMarker {
  constructor(private readonly name: string) {}
  toString(): string {
    return this.name;
  }
}

/** Stores information about how to sort documents by terms in an individual field. */
export class SortField {
  static readonly Type = SortFieldType;

  /** Represents sorting by document score (relevance). */
  static readonly FIELD_SCORE: SortField = new SortField(null, SortFieldType.SCORE);

  /** Represents sorting by document number (index order). */
  static readonly FIELD_DOC: SortField = new SortField(null, SortFieldType.DOC);

  private field: string | null = null;
  private type!: SortFieldType; // defaults to determining type dynamically
  /** @internal */ reverse = false; // defaults to natural order

  // Used for CUSTOM sort
  private comparatorSource: FieldComparatorSource | null = null;

  /** Sets the value to use for missing values: Integer.MAX_VALUE etc. for numeric types, or STRING_FIRST / STRING_LAST for strings. */
  missingValue: unknown = null;

  /** Pass this to {@link #setMissingValue} to have missing string values sort first. */
  static readonly STRING_FIRST: object = new MissingMarker("SortField.STRING_FIRST");

  /** Pass this to {@link #setMissingValue} to have missing string values sort last. */
  static readonly STRING_LAST: object = new MissingMarker("SortField.STRING_LAST");

  /** Creates a sort, possibly in reverse, by terms in the given field with the type of term values explicitly given; or a sort by a custom comparator source. */
  constructor(field: string | null, type: SortFieldType | FieldComparatorSource, reverse = false) {
    if (typeof type === "number") {
      this.initFieldType(field, type);
    } else {
      this.initFieldType(field, SortFieldType.CUSTOM);
      this.comparatorSource = type;
    }
    this.reverse = reverse;
  }

  /** Set the value to use for docs that don't have a value in the sort field. */
  setMissingValue(missingValue: unknown): void {
    if (this.type === SortFieldType.STRING || this.type === SortFieldType.STRING_VAL) {
      if (missingValue !== SortField.STRING_FIRST && missingValue !== SortField.STRING_LAST) {
        throw new IllegalArgumentException("For STRING type, missing value must be either STRING_FIRST or STRING_LAST");
      }
    } else if (this.type !== SortFieldType.INT && this.type !== SortFieldType.FLOAT && this.type !== SortFieldType.LONG && this.type !== SortFieldType.DOUBLE) {
      throw new IllegalArgumentException("Missing value only works for numeric or STRING types");
    }
    this.missingValue = missingValue;
  }

  // Sets field & type, and ensures field is not NULL unless type is SCORE or DOC
  private initFieldType(field: string | null, type: SortFieldType): void {
    this.type = type;
    if (field === null) {
      if (type !== SortFieldType.SCORE && type !== SortFieldType.DOC) {
        throw new IllegalArgumentException("field can only be null when type is SCORE or DOC");
      }
    } else {
      this.field = field;
    }
  }

  /** Returns the name of the field. Could return <code>null</code> if the sort is by SCORE or DOC. */
  getField(): string | null {
    return this.field;
  }

  /** Returns the type of contents in the field. */
  getType(): SortFieldType {
    return this.type;
  }

  /** Returns whether the sort should be reversed. */
  getReverse(): boolean {
    return this.reverse;
  }

  /** Returns the {@link FieldComparatorSource} used for custom sorting */
  getComparatorSource(): FieldComparatorSource | null {
    return this.comparatorSource;
  }

  toString(): string {
    let buffer = "";
    switch (this.type) {
      case SortFieldType.SCORE:
        buffer += "<score>";
        break;
      case SortFieldType.DOC:
        buffer += "<doc>";
        break;
      case SortFieldType.STRING:
        buffer += '<string: "' + this.field + '">';
        break;
      case SortFieldType.STRING_VAL:
        buffer += '<string_val: "' + this.field + '">';
        break;
      case SortFieldType.INT:
        buffer += '<int: "' + this.field + '">';
        break;
      case SortFieldType.LONG:
        buffer += '<long: "' + this.field + '">';
        break;
      case SortFieldType.FLOAT:
        buffer += '<float: "' + this.field + '">';
        break;
      case SortFieldType.DOUBLE:
        buffer += '<double: "' + this.field + '">';
        break;
      case SortFieldType.CUSTOM:
        buffer += '<custom:"' + this.field + '": ' + String(this.comparatorSource) + ">";
        break;
      case SortFieldType.REWRITEABLE:
        buffer += '<rewriteable: "' + this.field + '">';
        break;
      default:
        buffer += '<???: "' + this.field + '">';
        break;
    }

    if (this.reverse) buffer += "!";
    if (this.missingValue !== null) {
      buffer += " missingValue=";
      buffer += String(this.missingValue);
    }
    return buffer;
  }

  /** Returns true if <code>o</code> is equal to this. If a {@link FieldComparatorSource} was provided, it must properly implement equals (unless a singleton is always used). */
  equals(o: unknown): boolean {
    if (this === o) return true;
    if (!(o instanceof SortField)) return false;
    return (
      o.field === this.field &&
      o.type === this.type &&
      o.reverse === this.reverse &&
      (o.comparatorSource === null ? this.comparatorSource === null : (o.comparatorSource as { equals?: (x: unknown) => boolean }).equals?.(this.comparatorSource) ?? o.comparatorSource === this.comparatorSource)
    );
  }

  /** Returns a hash code for this {@link SortField} instance. */
  hashCode(): number {
    let hash = (this.type ^ (0x346565dd + (this.reverse ? 1231 : 1237))) ^ 0xaf5998bb;
    if (this.field !== null) hash = (hash + (javaStringHashCode(this.field) ^ 0xff5685dd)) | 0;
    return hash | 0;
  }

  private bytesComparator: Comparator<BytesRef> = BytesRef.getUTF8SortedAsUnicodeComparator();

  /** Set a comparator for use with sorting. The default uses {@link BytesRef#getUTF8SortedAsUnicodeComparator}. @deprecated */
  setBytesComparator(b: Comparator<BytesRef>): void {
    this.bytesComparator = b;
  }

  /** Returns the comparator used to sort by BYTES. */
  getBytesComparator(): Comparator<BytesRef> {
    return this.bytesComparator;
  }

  /** Returns the {@link FieldComparator} to use for sorting. */
  getComparator(numHits: number, sortPos: number): FieldComparator<unknown> {
    const mv = this.missingValue;
    switch (this.type) {
      case SortFieldType.SCORE:
        return new RelevanceComparator(numHits) as FieldComparator<unknown>;
      case SortFieldType.DOC:
        return new DocComparator(numHits) as FieldComparator<unknown>;
      case SortFieldType.INT:
        return new IntComparator(numHits, this.field!, mv as number | null) as FieldComparator<unknown>;
      case SortFieldType.FLOAT:
        return new FloatComparator(numHits, this.field!, mv as number | null) as FieldComparator<unknown>;
      case SortFieldType.LONG:
        return new LongComparator(numHits, this.field!, mv === null ? null : BigInt(mv as bigint | number)) as FieldComparator<unknown>;
      case SortFieldType.DOUBLE:
        return new DoubleComparator(numHits, this.field!, mv as number | null) as FieldComparator<unknown>;
      case SortFieldType.CUSTOM:
        return this.comparatorSource!.newComparator(this.field!, numHits, sortPos, this.reverse);
      case SortFieldType.STRING:
        return new TermOrdValComparator(numHits, this.field!, mv === SortField.STRING_LAST) as FieldComparator<unknown>;
      case SortFieldType.STRING_VAL:
        return new TermValComparator(numHits, this.field!, mv === SortField.STRING_LAST) as FieldComparator<unknown>;
      case SortFieldType.REWRITEABLE:
        throw new IllegalStateException("SortField needs to be rewritten through Sort.rewrite(..) and SortField.rewrite(..)");
      default:
        throw new IllegalStateException("Illegal sort type: " + this.type);
    }
  }

  /** Rewrites this SortField, returning a new SortField if a change is made. Subclasses should override this define their rewriting behavior when sorting is to be done with a {@link org.apache.lucene.search.IndexSearcher}. */
  rewrite(_searcher: IndexSearcher): SortField {
    return this;
  }

  /** Whether the relevance score is needed to sort documents. */
  needsScores(): boolean {
    return this.type === SortFieldType.SCORE;
  }
}
