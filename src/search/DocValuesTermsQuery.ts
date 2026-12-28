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

// Port of org.apache.lucene.search.DocValuesTermsQuery (Lucene 5.2.1).

import { NullPointerException } from "../errors.js";
import { DocValues } from "../index/DocValues.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { SortedSetDocValues } from "../index/SortedSetDocValues.js";
import { ArrayUtil } from "../util/ArrayUtil.js";
import type { Bits } from "../util/Bits.js";
import { BytesRef } from "../util/BytesRef.js";
import { Float, javaStringHashCode } from "../util/JavaNumbers.js";
import { LongBitSet } from "../util/LongBitSet.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import { RandomAccessWeight } from "./RandomAccessWeight.js";
import type { Weight } from "./Weight.js";

/** A {@link Query} that only accepts documents whose term value in the specified field is contained in the provided set of allowed terms. */
export class DocValuesTermsQuery extends Query {
  private readonly field: string;
  private readonly terms: BytesRef[];

  /** Creates a query for the given field and terms (BytesRef or String; the terms are sorted). */
  constructor(field: string, terms: Iterable<BytesRef | string>);
  constructor(field: string, ...terms: Array<BytesRef | string>);
  constructor(field: string, ...rest: unknown[]) {
    super();
    if (field === null || field === undefined) throw new NullPointerException();
    let list: Array<BytesRef | string>;
    if (rest.length === 1 && rest[0] !== null && typeof rest[0] === "object" && !(rest[0] instanceof BytesRef) && Symbol.iterator in (rest[0] as object)) {
      list = [...(rest[0] as Iterable<BytesRef | string>)];
    } else if (rest.length === 1 && (rest[0] === null || rest[0] === undefined)) {
      throw new NullPointerException("Collection of terms must not be null");
    } else {
      list = rest as Array<BytesRef | string>;
    }
    this.field = field;
    this.terms = list.map((t) => (typeof t === "string" ? new BytesRef(t) : t));
    ArrayUtil.timSort(this.terms, BytesRef.getUTF8SortedAsUnicodeComparator());
  }

  override equals(obj: unknown): boolean {
    if (obj instanceof DocValuesTermsQuery === false) {
      return false;
    }
    const that = obj as DocValuesTermsQuery;
    if (!super.equals(obj)) {
      return false;
    }
    if (this.field !== that.field) {
      return false;
    }
    return this.terms.length === that.terms.length && this.terms.every((t, i) => t.equals(that.terms[i]));
  }

  override hashCode(): number {
    // Objects.hash(field, Arrays.asList(terms), getBoost())
    let lh = 1;
    for (const t of this.terms) lh = (Math.imul(31, lh) + t.hashCode()) | 0;
    let h = 1;
    h = (Math.imul(31, h) + javaStringHashCode(this.field)) | 0;
    h = (Math.imul(31, h) + lh) | 0;
    h = (Math.imul(31, h) + Float.floatToIntBits(this.getBoost())) | 0;
    return h;
  }

  toStringField(_defaultField: string): string {
    let sb = this.field + ": [";
    for (const term of this.terms) {
      sb += term.toString() + ", ";
    }
    if (this.terms.length > 0) {
      sb = sb.slice(0, sb.length - 2);
    }
    return sb + "]";
  }

  override createWeight(_searcher: IndexSearcher, _needsScores: boolean): Weight {
    const field = this.field;
    const terms = this.terms;
    return new (class extends RandomAccessWeight {
      constructor(q: Query) {
        super(q);
      }

      protected getMatchingDocs(context: LeafReaderContext): Bits | null {
        const values = DocValues.getSortedSet(context.reader(), field);
        const bits = new LongBitSet(values.getValueCount());
        for (const term of terms) {
          const ord = values.lookupTerm(term);
          if (ord >= 0) {
            bits.set(ord);
          }
        }

        return {
          get(doc: number): boolean {
            values.setDocument(doc);
            for (let ord = values.nextOrd(); ord !== SortedSetDocValues.NO_MORE_ORDS; ord = values.nextOrd()) {
              if (bits.get(ord)) {
                return true;
              }
            }
            return false;
          },
          length(): number {
            return context.reader().maxDoc();
          },
        };
      }
    })(this);
  }
}
