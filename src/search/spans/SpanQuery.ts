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

// Port of org.apache.lucene.search.spans.SpanQuery (Lucene 5.2.1).

import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import type { Bits } from "../../util/Bits.js";
import type { IndexSearcher } from "../IndexSearcher.js";
import { Query } from "../Query.js";
import type { Spans } from "./Spans.js";
import { SpanWeight } from "./SpanWeight.js";
import type { TermContextMap } from "./TermContextMap.js";

/** Base class for span-based queries. */
export abstract class SpanQuery extends Query {
  /** Expert: Returns the matches for this query in an index. Used internally to search for spans. */
  abstract getSpans(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans | null;

  /** Extract terms from these spans (protected in Java; public here because SpanWeight and the other span queries call it). @internal */
  abstract extractTerms(terms: Set<Term>): void;

  /** Returns the name of the field matched by this query. Note that this may return null if the query matches no terms. */
  abstract getField(): string | null;

  override createWeight(searcher: IndexSearcher, needsScores: boolean): SpanWeight {
    return new SpanWeight(this, searcher, needsScores);
  }
}
