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
// Port of org.apache.lucene.search.Sort (Lucene 5.2.1).

import { SortField } from "./SortField.js";
import type { IndexSearcher } from "./IndexSearcher.js";

/** Encapsulates sort criteria for returned hits. */
export class Sort {
  /** Represents sorting by computed relevance. Using this sort criteria returns the same results as calling {@link IndexSearcher#search(Query,int)} without a sort criteria, only with slightly more overhead. */
  static readonly RELEVANCE: Sort = new Sort();

  /** Represents sorting by index order. */
  static readonly INDEXORDER: Sort = new Sort(SortField.FIELD_DOC);

  // internal representation of the sort criteria
  /** @internal */ fields!: SortField[];

  /** Sorts by computed relevance, or by the given SortField(s) (in priority order). */
  constructor(...fields: SortField[]) {
    if (fields.length === 0) this.setSort(SortField.FIELD_SCORE);
    else this.setSort(...fields);
  }

  /** Sets the sort to the given criteria in succession: the first SortField is checked first, but if it produces a tie, then the second SortField is used to break the tie, etc. */
  setSort(...fields: SortField[]): void {
    this.fields = fields;
  }

  /** Representation of the sort criteria. */
  getSort(): SortField[] {
    return this.fields;
  }

  /** Rewrites the SortFields in this Sort, returning a new Sort if any of the fields changes during their rewriting. */
  rewrite(searcher: IndexSearcher): Sort {
    let changed = false;

    const rewrittenSortFields = new Array<SortField>(this.fields.length);
    for (let i = 0; i < this.fields.length; i++) {
      rewrittenSortFields[i] = this.fields[i]!.rewrite(searcher);
      if (this.fields[i] !== rewrittenSortFields[i]) changed = true;
    }

    return changed ? new Sort(...rewrittenSortFields) : this;
  }

  toString(): string {
    let buffer = "";
    for (let i = 0; i < this.fields.length; i++) {
      buffer += this.fields[i]!.toString();
      if (i + 1 < this.fields.length) buffer += ",";
    }
    return buffer;
  }

  /** Returns true if <code>o</code> is equal to this. */
  equals(o: unknown): boolean {
    if (this === o) return true;
    if (!(o instanceof Sort)) return false;
    return this.fields.length === o.fields.length && this.fields.every((f, i) => f.equals(o.fields[i]));
  }

  /** Returns a hash code value for this object. */
  hashCode(): number {
    let h = 1;
    for (const f of this.fields) h = (Math.imul(31, h) + f.hashCode()) | 0;
    return (0x45aaf665 + h) | 0;
  }

  /** Returns true if the relevance score is needed to sort documents. */
  needsScores(): boolean {
    for (const sortField of this.fields) {
      if (sortField.needsScores()) return true;
    }
    return false;
  }
}
