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

// Port of org.apache.lucene.search.spans.SpanTermQuery (Lucene 5.2.1).

import { IllegalStateException, NullPointerException } from "../../errors.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import { PostingsEnum } from "../../index/PostingsEnum.js";
import type { Term } from "../../index/Term.js";
import type { TermState } from "../../index/TermState.js";
import type { Bits } from "../../util/Bits.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import { addTerm } from "../termSet.js";
import { SpanQuery } from "./SpanQuery.js";
import type { Spans } from "./Spans.js";
import type { TermContextMap } from "./TermContextMap.js";
import { TermSpans } from "./TermSpans.js";

/** Matches spans containing a term. This should not be used for terms that are indexed at position Integer.MAX_VALUE. */
export class SpanTermQuery extends SpanQuery {
  protected term: Term;

  /** Construct a SpanTermQuery matching the named term's spans. */
  constructor(term: Term) {
    super();
    if (term === null || term === undefined) throw new NullPointerException();
    this.term = term;
  }

  /** Return the term whose spans are matched. */
  getTerm(): Term {
    return this.term;
  }

  getField(): string {
    return this.term.field();
  }

  extractTerms(terms: Set<Term>): void {
    addTerm(terms, this.term);
  }

  toStringField(field: string): string {
    let buffer = "";
    if (this.term.field() === field) buffer += this.term.text();
    else buffer += this.term.toString();
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  override hashCode(): number {
    const prime = 31;
    let result = super.hashCode();
    result = (Math.imul(prime, result) + this.term.hashCode()) | 0;
    return result;
  }

  override equals(obj: unknown): boolean {
    if (!super.equals(obj)) {
      return false;
    }
    const other = obj as SpanTermQuery;
    return this.term.equals(other.term);
  }

  getSpans(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans | null {
    const termContext = termContexts.get(this.term);
    let state: TermState | null;
    if (termContext === null) {
      // this happens with span-not query, as it doesn't include the NOT side in extractTerms()
      // so we seek to the term now in this segment..., this sucks because it's ugly mostly!
      const terms = context.reader().terms(this.term.field());
      if (terms !== null) {
        if (terms.hasPositions() === false) {
          throw new IllegalStateException('field "' + this.term.field() + '" was indexed without position data; cannot run SpanTermQuery (term=' + this.term.text() + ")");
        }

        const termsEnum = terms.iterator();
        if (termsEnum.seekExact(this.term.bytes())) {
          state = termsEnum.termState();
        } else {
          state = null;
        }
      } else {
        state = null;
      }
    } else {
      state = termContext.get(context.ord);
    }

    if (state === null) {
      // term is not present in that reader
      return null;
    }

    const termsEnum = context.reader().terms(this.term.field())!.iterator();
    termsEnum.seekExact(this.term.bytes(), state);

    const postings = termsEnum.postings(acceptDocs, null, PostingsEnum.PAYLOADS);
    return new TermSpans(postings!, this.term);
  }
}
