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

// Port of org.apache.lucene.search.DocValuesTermsFilter (Lucene 5.2.1).

import { DocValues } from "../index/DocValues.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Bits } from "../util/Bits.js";
import { BytesRef } from "../util/BytesRef.js";
import { FixedBitSet } from "../util/FixedBitSet.js";
import { javaStringHashCode } from "../util/JavaNumbers.js";
import type { DocIdSet } from "./DocIdSet.js";
import { DocValuesDocIdSet } from "./DocValuesDocIdSet.js";
import { Filter } from "./Filter.js";

/** A {@link Filter} that only accepts documents whose single term value in the specified field is contained in the provided set of allowed terms. */
export class DocValuesTermsFilter extends Filter {
  private readonly field: string;
  private readonly terms: BytesRef[];

  /** Creates a filter for the given field and terms (BytesRefs or Strings). */
  constructor(field: string, ...terms: Array<BytesRef | string>) {
    super();
    this.field = field;
    this.terms = terms.map((t) => (typeof t === "string" ? new BytesRef(t) : t));
  }

  getDocIdSet(context: LeafReaderContext, acceptDocs: Bits | null): DocIdSet | null {
    const fcsi = DocValues.getSorted(context.reader(), this.field);
    const bits = new FixedBitSet(fcsi.getValueCount());
    for (let i = 0; i < this.terms.length; i++) {
      const ord = fcsi.lookupTerm(this.terms[i]!);
      if (ord >= 0) {
        bits.set(ord);
      }
    }
    return new (class extends DocValuesDocIdSet {
      constructor() {
        super(context.reader().maxDoc(), acceptDocs);
      }
      protected matchDoc(doc: number): boolean {
        const ord = fcsi.getOrd(doc);
        if (ord === -1) {
          return false;
        } else {
          return bits.get(ord);
        }
      }
    })();
  }

  toStringField(_defaultField: string): string {
    let sb = "";
    sb += this.field + ": [";
    for (const term of this.terms) {
      sb += term.toString() + ", ";
    }
    if (this.terms.length > 0) {
      sb = sb.slice(0, sb.length - 2);
    }
    return sb + "]";
  }

  override equals(obj: unknown): boolean {
    if (super.equals(obj) === false) {
      return false;
    }
    const other = obj as DocValuesTermsFilter;
    return this.field === other.field && this.terms.length === other.terms.length && this.terms.every((t, i) => t.equals(other.terms[i]));
  }

  override hashCode(): number {
    let h = super.hashCode();
    h = (Math.imul(31, h) + javaStringHashCode(this.field)) | 0;
    let lh = 1;
    for (const t of this.terms) lh = (Math.imul(31, lh) + t.hashCode()) | 0;
    h = (Math.imul(31, h) + lh) | 0;
    return h;
  }
}
