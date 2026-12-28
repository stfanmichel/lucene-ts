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

// Port of org.apache.lucene.search.spans.SpanOrQuery (Lucene 5.2.1).
// Deviation: the Java anonymous Spans returned by getSpans is the module-private class OrSpans.

import { IllegalArgumentException } from "../../errors.js";
import type { IndexReader } from "../../index/IndexReader.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import type { Bits } from "../../util/Bits.js";
import { lassert } from "../../util/assertions.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import { DisiPriorityQueue } from "../DisiPriorityQueue.js";
import { DisiWrapper } from "../DisiWrapper.js";
import { DisjunctionDISIApproximation } from "../DisjunctionDISIApproximation.js";
import type { Query } from "../Query.js";
import { TwoPhaseIterator } from "../TwoPhaseIterator.js";
import { SpanPositionQueue } from "./SpanPositionQueue.js";
import { SpanQuery } from "./SpanQuery.js";
import { Spans } from "./Spans.js";
import type { TermContextMap } from "./TermContextMap.js";

/** Matches the union of its clauses. */
export class SpanOrQuery extends SpanQuery {
  private clauses: SpanQuery[];
  private field: string | null = null;

  /** Construct a SpanOrQuery merging the provided clauses. All clauses must have the same field. */
  constructor(...clauses: SpanQuery[]) {
    super();
    this.clauses = [];
    for (const seq of clauses) {
      this.addClause(seq);
    }
  }

  /** Adds a clause to this query */
  addClause(clause: SpanQuery): void {
    if (this.field === null) {
      this.field = clause.getField();
    } else if (clause.getField() !== null && clause.getField() !== this.field) {
      throw new IllegalArgumentException("Clauses must have same field.");
    }
    this.clauses.push(clause);
  }

  /** Return the clauses whose spans are matched. */
  getClauses(): SpanQuery[] {
    return [...this.clauses];
  }

  getField(): string | null {
    return this.field;
  }

  extractTerms(terms: Set<Term>): void {
    for (const clause of this.clauses) {
      clause.extractTerms(terms);
    }
  }

  override clone(): SpanOrQuery {
    const sz = this.clauses.length;
    const newClauses: SpanQuery[] = new Array<SpanQuery>(sz);
    for (let i = 0; i < sz; i++) {
      newClauses[i] = this.clauses[i]!.clone() as SpanQuery;
    }
    const soq = new SpanOrQuery(...newClauses);
    soq.setBoost(this.getBoost());
    return soq;
  }

  override rewrite(reader: IndexReader): Query {
    let clone: SpanOrQuery | null = null;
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

  toStringField(field: string): string {
    let buffer = "";
    buffer += "spanOr([";
    for (let i = 0; i < this.clauses.length; i++) {
      buffer += this.clauses[i]!.toString(field);
      if (i < this.clauses.length - 1) {
        buffer += ", ";
      }
    }
    buffer += "])";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  override equals(o: unknown): boolean {
    if (!super.equals(o)) {
      return false;
    }
    const that = o as SpanOrQuery;
    return this.clauses.length === that.clauses.length && this.clauses.every((c, i) => c.equals(that.clauses[i]));
  }

  override hashCode(): number {
    let h = super.hashCode();
    let ch = 1;
    for (const c of this.clauses) ch = (Math.imul(31, ch) + c.hashCode()) | 0;
    h = Math.imul(h, 7) ^ ch;
    return h;
  }

  getSpans(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans | null {
    const subSpans: Spans[] = [];

    for (const sq of this.clauses) {
      const spans = sq.getSpans(context, acceptDocs, termContexts);
      if (spans !== null) {
        subSpans.push(spans);
      }
    }

    if (subSpans.length === 0) {
      return null;
    } else if (subSpans.length === 1) {
      return subSpans[0]!;
    }

    const byDocQueue = new DisiPriorityQueue<Spans>(subSpans.length);
    for (const spans of subSpans) {
      byDocQueue.add(new DisiWrapper<Spans>(spans));
    }

    const byPositionQueue = new SpanPositionQueue(subSpans.length); // when empty use -1

    return new OrSpans(this, subSpans, byDocQueue, byPositionQueue);
  }
}

class OrSpans extends Spans {
  private topPositionSpans: Spans | null = null;
  private lastDocTwoPhaseMatched = -1;
  private _cost = -1;

  constructor(
    private readonly query: SpanOrQuery,
    private readonly subSpans: readonly Spans[],
    private readonly byDocQueue: DisiPriorityQueue<Spans>,
    private readonly byPositionQueue: SpanPositionQueue,
  ) {
    super();
  }

  nextDoc(): number {
    this.topPositionSpans = null;
    let topDocSpans = this.byDocQueue.top();
    const currentDoc = topDocSpans.doc;
    do {
      topDocSpans.doc = topDocSpans.iterator.nextDoc();
      topDocSpans = this.byDocQueue.updateTop();
    } while (topDocSpans.doc === currentDoc);
    return topDocSpans.doc;
  }

  advance(target: number): number {
    this.topPositionSpans = null;
    let topDocSpans = this.byDocQueue.top();
    do {
      topDocSpans.doc = topDocSpans.iterator.advance(target);
      topDocSpans = this.byDocQueue.updateTop();
    } while (topDocSpans.doc < target);
    return topDocSpans.doc;
  }

  docID(): number {
    const topDocSpans = this.byDocQueue.top();
    return topDocSpans.doc;
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    let hasApproximation = false;
    for (const w of this.byDocQueue) {
      if (w.twoPhaseView !== null) {
        hasApproximation = true;
        break;
      }
    }

    if (!hasApproximation) {
      // none of the sub spans supports approximations
      return null;
    }

    const self = this;
    return new (class extends TwoPhaseIterator {
      constructor() {
        super(new DisjunctionDISIApproximation<Spans>(self.byDocQueue));
      }
      matches(): boolean {
        return self.twoPhaseCurrentDocMatches();
      }
    })();
  }

  twoPhaseCurrentDocMatches(): boolean {
    let listAtCurrentDoc: DisiWrapper<Spans> | null = this.byDocQueue.topList();
    // remove the head of the list as long as it does not match
    const currentDoc = listAtCurrentDoc.doc;
    while (listAtCurrentDoc!.twoPhaseView !== null) {
      if (listAtCurrentDoc!.twoPhaseView!.matches()) {
        // use this spans for positions at current doc:
        listAtCurrentDoc!.lastApproxMatchDoc = currentDoc;
        break;
      }
      // do not use this spans for positions at current doc:
      listAtCurrentDoc!.lastApproxNonMatchDoc = currentDoc;
      listAtCurrentDoc = listAtCurrentDoc!.next;
      if (listAtCurrentDoc === null) {
        return false;
      }
    }
    this.lastDocTwoPhaseMatched = currentDoc;
    this.topPositionSpans = null;
    return true;
  }

  private fillPositionQueue(): void {
    // called at first nextStartPosition
    lassert(() => this.byPositionQueue.size() === 0);
    // add all matching Spans at current doc to byPositionQueue
    let listAtCurrentDoc: DisiWrapper<Spans> | null = this.byDocQueue.topList();
    while (listAtCurrentDoc !== null) {
      let spansAtDoc: Spans | null = listAtCurrentDoc.iterator;
      if (this.lastDocTwoPhaseMatched === listAtCurrentDoc.doc) {
        // matched by DisjunctionDisiApproximation
        if (listAtCurrentDoc.twoPhaseView !== null) {
          // matched by approximation
          if (listAtCurrentDoc.lastApproxNonMatchDoc === listAtCurrentDoc.doc) {
            // matches() returned false
            spansAtDoc = null;
          } else {
            if (listAtCurrentDoc.lastApproxMatchDoc !== listAtCurrentDoc.doc) {
              if (!listAtCurrentDoc.twoPhaseView.matches()) {
                spansAtDoc = null;
              }
            }
          }
        }
      }

      if (spansAtDoc !== null) {
        const sd = spansAtDoc;
        lassert(() => sd.docID() === listAtCurrentDoc!.doc);
        lassert(() => sd.startPosition() === -1);
        spansAtDoc.nextStartPosition();
        lassert(() => sd.startPosition() !== Spans.NO_MORE_POSITIONS);
        this.byPositionQueue.add(spansAtDoc);
      }
      listAtCurrentDoc = listAtCurrentDoc.next;
    }
    lassert(() => this.byPositionQueue.size() > 0);
  }

  nextStartPosition(): number {
    if (this.topPositionSpans === null) {
      this.byPositionQueue.clear();
      this.fillPositionQueue(); // fills byPositionQueue at first position
      this.topPositionSpans = this.byPositionQueue.top();
    } else {
      this.topPositionSpans.nextStartPosition();
      this.topPositionSpans = this.byPositionQueue.updateTop();
    }
    return this.topPositionSpans!.startPosition();
  }

  startPosition(): number {
    return this.topPositionSpans === null ? -1 : this.topPositionSpans.startPosition();
  }

  endPosition(): number {
    return this.topPositionSpans === null ? -1 : this.topPositionSpans.endPosition();
  }

  getPayload(): Array<Uint8Array | null> | null {
    return this.topPositionSpans === null ? null : this.topPositionSpans.isPayloadAvailable() ? [...this.topPositionSpans.getPayload()!] : null;
  }

  isPayloadAvailable(): boolean {
    return this.topPositionSpans !== null && this.topPositionSpans.isPayloadAvailable();
  }

  override toString(): string {
    return "spanOr(" + this.query + ")@" + this.docID() + ": " + this.startPosition() + " - " + this.endPosition();
  }

  cost(): number {
    if (this._cost === -1) {
      this._cost = 0;
      for (const spans of this.subSpans) {
        this._cost += spans.cost();
      }
    }
    return this._cost;
  }
}
