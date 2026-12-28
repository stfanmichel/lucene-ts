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

// Port of org.apache.lucene.search.spans.SpanPositionCheckQuery (Lucene 5.2.1).

import { NullPointerException } from "../../errors.js";
import type { IndexReader } from "../../index/IndexReader.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import type { Bits } from "../../util/Bits.js";
import type { Query } from "../Query.js";
import { AcceptStatus, FilterSpans } from "./FilterSpans.js";
import { SpanQuery } from "./SpanQuery.js";
import type { Spans } from "./Spans.js";
import type { TermContextMap } from "./TermContextMap.js";

class PositionCheckSpans extends FilterSpans {
  constructor(
    in_: Spans,
    private readonly query: SpanPositionCheckQuery,
  ) {
    super(in_);
  }

  protected accept(candidate: Spans): AcceptStatus {
    return this.query.acceptPosition(candidate);
  }
}

/** Base class for filtering a SpanQuery based on the position of a match. */
export abstract class SpanPositionCheckQuery extends SpanQuery {
  protected match: SpanQuery;

  constructor(match: SpanQuery) {
    super();
    if (match === null || match === undefined) throw new NullPointerException();
    this.match = match;
  }

  /** @return the SpanQuery whose matches are filtered. */
  getMatch(): SpanQuery {
    return this.match;
  }

  getField(): string | null {
    return this.match.getField();
  }

  extractTerms(terms: Set<Term>): void {
    this.match.extractTerms(terms);
  }

  /** Implementing classes are required to return whether the current position is a match for the passed in "match" {@link SpanQuery} (protected in Java; public here because it is called from the filtering Spans). @internal */
  abstract acceptPosition(spans: Spans): AcceptStatus;

  getSpans(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans | null {
    const matchSpans = this.match.getSpans(context, acceptDocs, termContexts);
    return matchSpans === null ? null : new PositionCheckSpans(matchSpans, this);
  }

  override rewrite(reader: IndexReader): Query {
    let clone: SpanPositionCheckQuery | null = null;

    const rewritten = this.match.rewrite(reader) as SpanQuery;
    if (rewritten !== this.match) {
      clone = this.clone() as SpanPositionCheckQuery;
      clone.match = rewritten;
    }

    if (clone !== null) {
      return clone; // some clauses rewrote
    } else {
      return this; // no clauses rewrote
    }
  }

  override equals(o: unknown): boolean {
    if (!super.equals(o)) {
      return false;
    }
    const spcq = o as SpanPositionCheckQuery;
    return this.match.equals(spcq.match);
  }

  override hashCode(): number {
    return this.match.hashCode() ^ super.hashCode();
  }
}
