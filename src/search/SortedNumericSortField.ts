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

// Port of org.apache.lucene.search.SortedNumericSortField (Lucene 5.2.1). Java long values are bigints.

import { NullPointerException } from "../errors.js";
import { DocValues } from "../index/DocValues.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { NumericDocValues } from "../index/NumericDocValues.js";
import { javaStringHashCode } from "../util/JavaNumbers.js";
import { DoubleComparator, FloatComparator, IntComparator, LongComparator } from "./FieldComparator.js";
import type { FieldComparator } from "./FieldComparator.js";
import { SortedNumericSelector, SortedNumericSelectorType } from "./SortedNumericSelector.js";
import { SortField, SortFieldType } from "./SortField.js";

/**
 * SortField for {@link SortedNumericDocValues}. A SortedNumericDocValues contains multiple values for a field, so sorting with this technique "selects" a value as the representative sort value for the document.
 */
export class SortedNumericSortField extends SortField {
  private readonly selector: SortedNumericSelectorType;
  private readonly numericType: SortFieldType;

  /** Creates a sort, possibly in reverse, specifying how the sort value from the document's set is selected (MIN by default). */
  constructor(field: string, type: SortFieldType, reverse: boolean = false, selector: SortedNumericSelectorType = SortedNumericSelectorType.MIN) {
    super(field, SortFieldType.CUSTOM, reverse);
    if (selector === null || selector === undefined) {
      throw new NullPointerException();
    }
    if (type === null || type === undefined) {
      throw new NullPointerException();
    }
    this.selector = selector;
    this.numericType = type;
  }

  /** Returns the selector in use for this sort */
  getSelector(): SortedNumericSelectorType {
    return this.selector;
  }

  /** Returns the numeric type of the sorted values (no Java counterpart: the Java field is private; used by the golden tests to render values). @internal */
  getNumericType(): SortFieldType {
    return this.numericType;
  }

  override hashCode(): number {
    const prime = 31;
    let result = super.hashCode();
    result = (Math.imul(prime, result) + javaStringHashCode(this.selector)) | 0;
    result = (Math.imul(prime, result) + javaStringHashCode(SortFieldType[this.numericType]!)) | 0;
    return result;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (!super.equals(obj)) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    const other = obj as SortedNumericSortField;
    if (this.selector !== other.selector) return false;
    if (this.numericType !== other.numericType) return false;
    return true;
  }

  override toString(): string {
    let buffer = "";
    buffer += '<sortednumeric: "' + this.getField() + '">';
    if (this.getReverse()) buffer += "!";
    if (this.missingValue !== null) {
      buffer += " missingValue=";
      buffer += String(this.missingValue);
    }
    buffer += " selector=";
    buffer += this.selector;
    buffer += " type=";
    buffer += SortFieldType[this.numericType];
    return buffer;
  }

  override setMissingValue(missingValue: unknown): void {
    this.missingValue = missingValue;
  }

  override getComparator(numHits: number, sortPos: number): FieldComparator<unknown> {
    void sortPos;
    const selector = this.selector;
    const type = this.numericType;
    const mv = this.missingValue;
    const view = (context: LeafReaderContext, field: string): NumericDocValues => SortedNumericSelector.wrap(DocValues.getSortedNumeric(context.reader(), field), selector, type);
    switch (type) {
      case SortFieldType.INT:
        return new (class extends IntComparator {
          protected override getNumericDocValues(context: LeafReaderContext, field: string): NumericDocValues {
            return view(context, field);
          }
        })(numHits, this.getField()!, mv as number | null) as FieldComparator<unknown>;
      case SortFieldType.FLOAT:
        return new (class extends FloatComparator {
          protected override getNumericDocValues(context: LeafReaderContext, field: string): NumericDocValues {
            return view(context, field);
          }
        })(numHits, this.getField()!, mv as number | null) as FieldComparator<unknown>;
      case SortFieldType.LONG:
        return new (class extends LongComparator {
          protected override getNumericDocValues(context: LeafReaderContext, field: string): NumericDocValues {
            return view(context, field);
          }
        })(numHits, this.getField()!, mv === null ? null : BigInt(mv as bigint | number)) as FieldComparator<unknown>;
      case SortFieldType.DOUBLE:
        return new (class extends DoubleComparator {
          protected override getNumericDocValues(context: LeafReaderContext, field: string): NumericDocValues {
            return view(context, field);
          }
        })(numHits, this.getField()!, mv as number | null) as FieldComparator<unknown>;
      default:
        throw new Error("AssertionError");
    }
  }
}
