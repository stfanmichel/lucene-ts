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

// Port of org.apache.lucene.search.SortedSetSortField (Lucene 5.2.1).

import { IllegalArgumentException, NullPointerException } from "../errors.js";
import { DocValues } from "../index/DocValues.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { SortedDocValues } from "../index/SortedDocValues.js";
import { javaStringHashCode } from "../util/JavaNumbers.js";
import { TermOrdValComparator } from "./FieldComparator.js";
import type { FieldComparator } from "./FieldComparator.js";
import { SortedSetSelector, SortedSetSelectorType } from "./SortedSetSelector.js";
import { SortField, SortFieldType } from "./SortField.js";

/**
 * SortField for {@link SortedSetDocValues}. A SortedSetDocValues contains multiple values for a field, so sorting with this technique "selects" a value as the representative sort value for the document.
 */
export class SortedSetSortField extends SortField {
  private readonly selector: SortedSetSelectorType;

  /** Creates a sort, possibly in reverse, specifying how the sort value from the document's set is selected (MIN by default). */
  constructor(field: string, reverse: boolean, selector: SortedSetSelectorType = SortedSetSelectorType.MIN) {
    super(field, SortFieldType.CUSTOM, reverse);
    if (selector === null || selector === undefined) {
      throw new NullPointerException();
    }
    this.selector = selector;
  }

  /** Returns the selector in use for this sort */
  getSelector(): SortedSetSelectorType {
    return this.selector;
  }

  override hashCode(): number {
    return (Math.imul(31, super.hashCode()) + javaStringHashCode(this.selector)) | 0;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (!super.equals(obj)) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    const other = obj as SortedSetSortField;
    if (this.selector !== other.selector) return false;
    return true;
  }

  override toString(): string {
    let buffer = "";
    buffer += '<sortedset: "' + this.getField() + '">';
    if (this.getReverse()) buffer += "!";
    if (this.missingValue !== null) {
      buffer += " missingValue=";
      buffer += String(this.missingValue);
    }
    buffer += " selector=";
    buffer += this.selector;
    return buffer;
  }

  /** Set how missing values (the empty set) are sorted. Note that this must be {@link SortField#STRING_FIRST} or {@link SortField#STRING_LAST}. */
  override setMissingValue(missingValue: unknown): void {
    if (missingValue !== SortField.STRING_FIRST && missingValue !== SortField.STRING_LAST) {
      throw new IllegalArgumentException("For SORTED_SET type, missing value must be either STRING_FIRST or STRING_LAST");
    }
    this.missingValue = missingValue;
  }

  override getComparator(numHits: number, sortPos: number): FieldComparator<unknown> {
    void sortPos;
    const selector = this.selector;
    return new (class extends TermOrdValComparator {
      protected override getSortedDocValues(context: LeafReaderContext, field: string): SortedDocValues {
        const sortedSet = DocValues.getSortedSet(context.reader(), field);
        return SortedSetSelector.wrap(sortedSet, selector);
      }
    })(numHits, this.getField()!, this.missingValue === SortField.STRING_LAST) as FieldComparator<unknown>;
  }
}
