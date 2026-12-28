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

// Port of org.apache.lucene.search.FieldValueFilter (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { DocValues } from "../index/DocValues.js";
import { BitDocIdSet } from "../util/BitDocIdSet.js";
import { BitSet } from "../util/BitSet.js";
import { Bits } from "../util/Bits.js";
import { javaStringHashCode } from "../util/JavaNumbers.js";
import { BitsFilteredDocIdSet } from "./BitsFilteredDocIdSet.js";
import type { DocIdSet } from "./DocIdSet.js";
import { DocValuesDocIdSet } from "./DocValuesDocIdSet.js";
import { Filter } from "./Filter.js";

/** A {@link Filter} that accepts all documents that have one or more values in a given field. */
export class FieldValueFilter extends Filter {
  private readonly _field: string;
  private readonly _negate: boolean;

  /** Creates a new {@link FieldValueFilter} @param field the field to filter @param negate iff <code>true</code> all documents with no value in the given field are accepted. */
  constructor(field: string, negate: boolean = false) {
    super();
    this._field = field;
    this._negate = negate;
  }

  /** Returns the field this filter is applied on. */
  field(): string {
    return this._field;
  }

  /** Returns <code>true</code> iff this filter is negated, otherwise <code>false</code> */
  negate(): boolean {
    return this._negate;
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    const docsWithField = DocValues.getDocsWithField(context.reader(), this._field);
    if (this._negate) {
      if (docsWithField instanceof Bits.MatchAllBits) {
        return null;
      }
      return new (class extends DocValuesDocIdSet {
        constructor() {
          super(context.reader().maxDoc(), acceptDocs);
        }
        protected matchDoc(doc: number): boolean {
          return !docsWithField.get(doc);
        }
      })();
    } else {
      if (docsWithField instanceof Bits.MatchNoBits) {
        return null;
      }
      if (docsWithField instanceof BitSet) {
        return BitsFilteredDocIdSet.wrap(new BitDocIdSet(docsWithField), acceptDocs);
      }
      return new (class extends DocValuesDocIdSet {
        constructor() {
          super(context.reader().maxDoc(), acceptDocs);
        }
        protected matchDoc(doc: number): boolean {
          return docsWithField.get(doc);
        }
      })();
    }
  }

  override hashCode(): number {
    const prime = 31;
    let result = super.hashCode();
    result = (Math.imul(prime, result) + javaStringHashCode(this._field)) | 0;
    result = (Math.imul(prime, result) + (this._negate ? 1231 : 1237)) | 0;
    return result;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (super.equals(obj) === false) {
      return false;
    }
    const other = obj as FieldValueFilter;
    if (this._field !== other._field) return false;
    if (this._negate !== other._negate) return false;
    return true;
  }

  toStringField(_defaultField: string): string {
    return "FieldValueFilter [field=" + this._field + ", negate=" + this._negate + "]";
  }
}
