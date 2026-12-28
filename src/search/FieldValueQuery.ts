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

// Port of org.apache.lucene.search.FieldValueQuery (Lucene 5.2.1).

import { NullPointerException } from "../errors.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Bits } from "../util/Bits.js";
import { Float, javaStringHashCode } from "../util/JavaNumbers.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import { RandomAccessWeight } from "./RandomAccessWeight.js";
import type { Weight } from "./Weight.js";

/** A {@link Query} that matches documents that have a value for a given field as reported by {@link org.apache.lucene.index.LeafReader#getDocsWithField(String)}. */
export class FieldValueQuery extends Query {
  private readonly field: string;

  /** Create a query that will match that have a value for the given <code>field</code>. */
  constructor(field: string) {
    super();
    if (field === null || field === undefined) throw new NullPointerException();
    this.field = field;
  }

  override equals(obj: unknown): boolean {
    if (obj instanceof FieldValueQuery === false) {
      return false;
    }
    const that = obj as FieldValueQuery;
    return super.equals(obj) && this.field === that.field;
  }

  override hashCode(): number {
    // Objects.hash(getClass(), field, getBoost())
    let h = 1;
    h = (Math.imul(31, h) + javaStringHashCode(this.constructor.name)) | 0;
    h = (Math.imul(31, h) + javaStringHashCode(this.field)) | 0;
    h = (Math.imul(31, h) + Float.floatToIntBits(this.getBoost())) | 0;
    return h;
  }

  toStringField(_field: string): string {
    return "FieldValueQuery [field=" + this.field + "]" + ToStringUtils.boost(this.getBoost());
  }

  override createWeight(_searcher: IndexSearcher, _needsScores: boolean): Weight {
    const field = this.field;
    return new (class extends RandomAccessWeight {
      constructor(q: Query) {
        super(q);
      }

      protected getMatchingDocs(context: LeafReaderContext): Bits | null {
        return context.reader().getDocsWithField(field);
      }
    })(this);
  }
}
