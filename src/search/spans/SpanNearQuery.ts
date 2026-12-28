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

// Port of org.apache.lucene.search.spans.SpanNearQuery (Lucene 5.2.1).

import { IllegalArgumentException } from "../../errors.js";
import type { IndexReader } from "../../index/IndexReader.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import type { Bits } from "../../util/Bits.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import type { Query } from "../Query.js";
import { NearSpansOrdered } from "./NearSpansOrdered.js";
import { NearSpansPayloadOrdered } from "./NearSpansPayloadOrdered.js";
import { NearSpansUnordered } from "./NearSpansUnordered.js";
import { SpanQuery } from "./SpanQuery.js";
import type { Spans } from "./Spans.js";
import type { TermContextMap } from "./TermContextMap.js";

/** Matches spans which are near one another. One can specify <i>slop</i>, the maximum number of intervening unmatched positions, as well as whether matches are required to be in-order. */
export class SpanNearQuery extends SpanQuery {
  protected clauses: SpanQuery[];
  protected slop: number;
  protected inOrder: boolean;

  protected field: string | null = null;
  private collectPayloads: boolean;

  /** Construct a SpanNearQuery. Matches spans matching a span from each clause, with up to <code>slop</code> total unmatched positions between them. */
  constructor(clausesIn: readonly SpanQuery[], slop: number, inOrder: boolean, collectPayloads: boolean = true) {
    super();
    this.clauses = [];
    for (const clause of clausesIn) {
      if (this.field === null) {
        // check field
        this.field = clause.getField();
      } else if (clause.getField() !== null && clause.getField() !== this.field) {
        throw new IllegalArgumentException("Clauses must have same field.");
      }
      this.clauses.push(clause);
    }
    this.collectPayloads = collectPayloads;
    this.slop = slop | 0;
    this.inOrder = inOrder;
  }

  /** Return the clauses whose spans are matched. */
  getClauses(): SpanQuery[] {
    return [...this.clauses];
  }

  /** Return the maximum number of intervening unmatched positions permitted. */
  getSlop(): number {
    return this.slop;
  }

  /** Return true if matches are required to be in-order. */
  isInOrder(): boolean {
    return this.inOrder;
  }

  getField(): string | null {
    return this.field;
  }

  extractTerms(terms: Set<Term>): void {
    for (const clause of this.clauses) {
      clause.extractTerms(terms);
    }
  }

  toStringField(field: string): string {
    let buffer = "";
    buffer += "spanNear([";
    for (let i = 0; i < this.clauses.length; i++) {
      buffer += this.clauses[i]!.toString(field);
      if (i < this.clauses.length - 1) {
        buffer += ", ";
      }
    }
    buffer += "], ";
    buffer += this.slop;
    buffer += ", ";
    buffer += this.inOrder;
    buffer += ")";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  getSpans(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans | null {
    const subSpans: Spans[] = [];

    for (const seq of this.clauses) {
      const subSpan = seq.getSpans(context, acceptDocs, termContexts);
      if (subSpan !== null) {
        subSpans.push(subSpan);
      } else {
        return null; // all required
      }
    }

    // all NearSpans require at least two subSpans
    const terms = context.reader().terms(this.field!);
    if (terms === null) {
      return null; // field does not exist
    }

    return !this.inOrder ? new NearSpansUnordered(this, subSpans) : this.collectPayloads && terms.hasPayloads() ? new NearSpansPayloadOrdered(this, subSpans) : new NearSpansOrdered(this, subSpans);
  }

  override rewrite(reader: IndexReader): Query {
    let clone: SpanNearQuery | null = null;
    for (let i = 0; i < this.clauses.length; i++) {
      const c = this.clauses[i]!;
      const query = c.rewrite(reader) as SpanQuery;
      if (query !== c) {
        // clause rewrote: must clone
        if (clone === null) clone = this.clone();
        clone.clauses[i] = query;
      }
    }
    if (clone !== null) {
      return clone; // some clauses rewrote
    } else {
      return this; // no clauses rewrote
    }
  }

  override clone(): SpanNearQuery {
    const sz = this.clauses.length;
    const newClauses: SpanQuery[] = new Array<SpanQuery>(sz);
    for (let i = 0; i < sz; i++) {
      newClauses[i] = this.clauses[i]!.clone() as SpanQuery;
    }
    const spanNearQuery = new SpanNearQuery(newClauses, this.slop, this.inOrder);
    spanNearQuery.setBoost(this.getBoost());
    return spanNearQuery;
  }

  /** Returns true iff <code>o</code> is equal to this. */
  override equals(o: unknown): boolean {
    if (!super.equals(o)) {
      return false;
    }
    const spanNearQuery = o as SpanNearQuery;
    return (
      this.inOrder === spanNearQuery.inOrder &&
      this.slop === spanNearQuery.slop &&
      this.collectPayloads === spanNearQuery.collectPayloads &&
      this.clauses.length === spanNearQuery.clauses.length &&
      this.clauses.every((c, i) => c.equals(spanNearQuery.clauses[i]))
    );
  }

  override hashCode(): number {
    let result = super.hashCode();
    let ch = 1;
    for (const c of this.clauses) ch = (Math.imul(31, ch) + c.hashCode()) | 0;
    result ^= ch;
    result = (result + this.slop) | 0;
    const fac = 1 + (this.inOrder ? 8 : 4) + (this.collectPayloads ? 2 : 0);
    return Math.imul(fac, result);
  }
}
