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

// Port of org.apache.lucene.search.spans.FieldMaskingSpanQuery (Lucene 5.2.1).

import { NullPointerException } from "../../errors.js";
import type { IndexReader } from "../../index/IndexReader.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import type { Bits } from "../../util/Bits.js";
import { javaStringHashCode } from "../../util/JavaNumbers.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import type { IndexSearcher } from "../IndexSearcher.js";
import type { Query } from "../Query.js";
import { SpanQuery } from "./SpanQuery.js";
import type { Spans } from "./Spans.js";
import type { SpanWeight } from "./SpanWeight.js";
import type { TermContextMap } from "./TermContextMap.js";

/** Wrapper to allow {@link SpanQuery} objects participate in composite single-field SpanQueries by 'lying' about their search field. */
export class FieldMaskingSpanQuery extends SpanQuery {
  private maskedQuery: SpanQuery;
  private field: string;

  constructor(maskedQuery: SpanQuery, maskedField: string) {
    super();
    if (maskedQuery === null || maskedQuery === undefined || maskedField === null || maskedField === undefined) throw new NullPointerException();
    this.maskedQuery = maskedQuery;
    this.field = maskedField;
  }

  getField(): string {
    return this.field;
  }

  getMaskedQuery(): SpanQuery {
    return this.maskedQuery;
  }

  // :NOTE: getBoost and setBoost are not proxied to the maskedQuery
  // ...this is done to be more consistent with things like SpanFirstQuery

  getSpans(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans | null {
    return this.maskedQuery.getSpans(context, acceptDocs, termContexts);
  }

  extractTerms(terms: Set<Term>): void {
    this.maskedQuery.extractTerms(terms);
  }

  override createWeight(searcher: IndexSearcher, needsScores: boolean): SpanWeight {
    return this.maskedQuery.createWeight(searcher, needsScores);
  }

  override rewrite(reader: IndexReader): Query {
    let clone: FieldMaskingSpanQuery | null = null;

    const rewritten = this.maskedQuery.rewrite(reader) as SpanQuery;
    if (rewritten !== this.maskedQuery) {
      clone = this.clone() as FieldMaskingSpanQuery;
      clone.maskedQuery = rewritten;
    }

    if (clone !== null) {
      return clone;
    } else {
      return this;
    }
  }

  toStringField(field: string): string {
    let buffer = "";
    buffer += "mask(";
    buffer += this.maskedQuery.toString(field);
    buffer += ")";
    buffer += ToStringUtils.boost(this.getBoost());
    buffer += " as ";
    buffer += this.field;
    return buffer;
  }

  override equals(o: unknown): boolean {
    if (!super.equals(o)) {
      return false;
    }
    const other = o as FieldMaskingSpanQuery;
    return this.getField() === other.getField() && this.getMaskedQuery().equals(other.getMaskedQuery());
  }

  override hashCode(): number {
    return super.hashCode() ^ this.getMaskedQuery().hashCode() ^ javaStringHashCode(this.getField());
  }
}
