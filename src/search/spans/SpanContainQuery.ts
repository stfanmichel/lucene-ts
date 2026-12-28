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

// Port of org.apache.lucene.search.spans.SpanContainQuery (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { IllegalArgumentException, NullPointerException } from "../../errors.js";
import type { IndexReader } from "../../index/IndexReader.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import type { Bits } from "../../util/Bits.js";
import type { Query } from "../Query.js";
import { SpanQuery } from "./SpanQuery.js";
import type { Spans } from "./Spans.js";
import type { TermContextMap } from "./TermContextMap.js";

const rotl1 = (h: number): number => ((h << 1) | (h >>> 31)) | 0;

/** Base class for span queries serving as a container for two other span queries (SpanContainingQuery, SpanWithinQuery). */
export abstract class SpanContainQuery extends SpanQuery {
  /** @internal package-private in Java */
  big: SpanQuery;
  /** @internal package-private in Java */
  little: SpanQuery;

  /** @internal */
  constructor(big: SpanQuery, little: SpanQuery, boost: number) {
    super();
    if (big === null || big === undefined || little === null || little === undefined) throw new NullPointerException();
    this.big = big;
    this.little = little;
    if (big.getField() === null || little.getField() === null) throw new NullPointerException();
    if (big.getField() !== little.getField()) {
      throw new IllegalArgumentException("big and little not same field");
    }
    this.setBoost(boost);
  }

  getField(): string | null {
    return this.big.getField();
  }

  extractTerms(terms: Set<Term>): void {
    this.big.extractTerms(terms);
    this.little.extractTerms(terms);
  }

  /** @internal */
  prepareConjunction(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans[] | null {
    const bigSpans = this.big.getSpans(context, acceptDocs, termContexts);
    if (bigSpans === null) {
      return null;
    }
    const littleSpans = this.little.getSpans(context, acceptDocs, termContexts);
    if (littleSpans === null) {
      return null;
    }
    return [bigSpans, littleSpans];
  }

  /** @internal Java's toString(String field, String name) */
  toStringWithName(field: string, name: string): string {
    let buffer = "";
    buffer += name;
    buffer += "(";
    buffer += this.big.toString(field);
    buffer += ", ";
    buffer += this.little.toString(field);
    buffer += ")";
    return buffer;
  }

  abstract override clone(): SpanContainQuery;

  override rewrite(reader: IndexReader): Query {
    let clone: SpanContainQuery | null = null;
    const rewrittenBig = this.big.rewrite(reader) as SpanQuery;
    if (rewrittenBig !== this.big) {
      clone = this.clone();
      clone.big = rewrittenBig;
    }
    const rewrittenLittle = this.little.rewrite(reader) as SpanQuery;
    if (rewrittenLittle !== this.little) {
      if (clone === null) clone = this.clone();
      clone.little = rewrittenLittle;
    }
    return clone !== null ? clone : this;
  }

  override equals(o: unknown): boolean {
    if (!super.equals(o)) {
      return false;
    }
    const other = o as SpanContainQuery;
    return this.big.equals(other.big) && this.little.equals(other.little);
  }

  override hashCode(): number {
    let h = rotl1(super.hashCode());
    h ^= this.big.hashCode();
    h = rotl1(h);
    h ^= this.little.hashCode();
    return h;
  }
}
