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

// Port of org.apache.lucene.search.spans.NearSpansUnordered (Lucene 5.2.1).
// Deviation: the Java inner classes SpansCell / SpanPositionQueue are module-private classes holding a reference to the enclosing instance.

import { lassert } from "../../util/assertions.js";
import { PriorityQueue } from "../../util/PriorityQueue.js";
import type { TwoPhaseIterator } from "../TwoPhaseIterator.js";
import { NearSpans } from "./NearSpans.js";
import type { SpanNearQuery } from "./SpanNearQuery.js";
import { Spans } from "./Spans.js";

/** Cell of the unordered near spans: wraps a sub spans and keeps the total span length / max end position of the enclosing instance up to date. */
class SpansCell extends Spans {
  private spanLength = -1;
  readonly in_: Spans;
  private readonly outer: NearSpansUnordered;

  constructor(outer: NearSpansUnordered, spans: Spans) {
    super();
    this.outer = outer;
    this.in_ = spans;
  }

  nextStartPosition(): number {
    const res = this.in_.nextStartPosition();
    if (res !== Spans.NO_MORE_POSITIONS) {
      this.adjustLength();
    }
    this.adjustMax(); // also after last end position in current doc.
    return res;
  }

  private adjustLength(): void {
    if (this.spanLength !== -1) {
      this.outer.totalSpanLength -= this.spanLength; // subtract old, possibly from a previous doc
    }
    lassert(() => this.in_.startPosition() !== Spans.NO_MORE_POSITIONS);
    this.spanLength = this.endPosition() - this.startPosition();
    lassert(() => this.spanLength >= 0);
    this.outer.totalSpanLength += this.spanLength; // add new
  }

  private adjustMax(): void {
    lassert(() => this.docID() === this.outer.maxEndPositionCell!.docID());
    if (this.endPosition() > this.outer.maxEndPositionCell!.endPosition()) {
      this.outer.maxEndPositionCell = this;
    }
  }

  startPosition(): number {
    return this.in_.startPosition();
  }

  endPosition(): number {
    return this.in_.endPosition();
  }

  getPayload(): Array<Uint8Array | null> | null {
    return this.in_.getPayload();
  }

  isPayloadAvailable(): boolean {
    return this.in_.isPayloadAvailable();
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    return this.in_.asTwoPhaseIterator();
  }

  docID(): number {
    return this.in_.docID();
  }

  nextDoc(): number {
    return this.in_.nextDoc();
  }

  advance(target: number): number {
    return this.in_.advance(target);
  }

  cost(): number {
    return this.in_.cost();
  }

  override toString(): string {
    return "NearSpansUnordered.SpansCell(" + this.in_.toString() + ")";
  }
}

class CellPositionQueue extends PriorityQueue<SpansCell> {
  constructor(size: number) {
    super(size);
  }

  protected lessThan(spans1: SpansCell, spans2: SpansCell): boolean {
    return positionsOrdered(spans1, spans2);
  }
}

/** Check whether two Spans in the same document are ordered with possible overlap. */
export function positionsOrdered(spans1: Spans, spans2: Spans): boolean {
  lassert(
    () => spans1.docID() === spans2.docID(),
    () => "doc1 " + spans1.docID() + " != doc2 " + spans2.docID(),
  );
  const start1 = spans1.startPosition();
  const start2 = spans2.startPosition();
  return start1 === start2 ? spans1.endPosition() < spans2.endPosition() : start1 < start2;
}

/** Unordered near spans: all sub spans must match within the allowed slop, in any order. */
export class NearSpansUnordered extends NearSpans {
  private readonly subSpanCells: SpansCell[]; // in query order
  private readonly spanPositionQueue: CellPositionQueue;

  /** @internal accessed by SpansCell (private in Java's enclosing class) */
  totalSpanLength = 0;
  /** @internal accessed by SpansCell */
  maxEndPositionCell: SpansCell | null = null;

  constructor(query: SpanNearQuery, subSpans: readonly Spans[]) {
    super(query, subSpans);

    this.subSpanCells = [];
    for (const subSpan of subSpans) {
      // sub spans in query order
      this.subSpanCells.push(new SpansCell(this, subSpan));
    }
    this.spanPositionQueue = new CellPositionQueue(subSpans.length);
    this.singleCellToPositionQueue(); // -1 startPosition/endPosition also at doc -1
  }

  private singleCellToPositionQueue(): void {
    this.maxEndPositionCell = this.subSpanCells[0]!;
    lassert(() => this.maxEndPositionCell!.docID() === -1);
    lassert(() => this.maxEndPositionCell!.startPosition() === -1);
    this.spanPositionQueue.add(this.maxEndPositionCell);
  }

  private subSpanCellsToPositionQueue(): void {
    // used when all subSpanCells arrived at the same doc.
    this.spanPositionQueue.clear();
    for (const cell of this.subSpanCells) {
      lassert(() => cell.startPosition() === -1);
      cell.nextStartPosition();
      lassert(() => cell.startPosition() !== Spans.NO_MORE_POSITIONS);
      this.spanPositionQueue.add(cell);
    }
  }

  private minPositionCell(): SpansCell | null {
    return this.spanPositionQueue.top();
  }

  private atMatch(): boolean {
    lassert(() => this.minPositionCell()!.docID() === this.maxEndPositionCell!.docID());
    return this.maxEndPositionCell!.endPosition() - this.minPositionCell()!.startPosition() - this.totalSpanLength <= this.allowedSlop;
  }

  /** @internal */
  twoPhaseCurrentDocMatches(): boolean {
    // at doc with all subSpans
    this.subSpanCellsToPositionQueue();
    for (;;) {
      if (this.atMatch()) {
        this.atFirstInCurrentDoc = true;
        this.oneExhaustedInCurrentDoc = false;
        return true;
      }
      lassert(() => this.minPositionCell()!.startPosition() !== Spans.NO_MORE_POSITIONS);
      if (this.minPositionCell()!.nextStartPosition() !== Spans.NO_MORE_POSITIONS) {
        this.spanPositionQueue.updateTop();
      } else {
        // exhausted a subSpan in current doc
        return false;
      }
    }
  }

  nextStartPosition(): number {
    if (this.atFirstInCurrentDoc) {
      this.atFirstInCurrentDoc = false;
      return this.minPositionCell()!.startPosition();
    }
    while (this.minPositionCell()!.startPosition() === -1) {
      // initially at current doc
      this.minPositionCell()!.nextStartPosition();
      this.spanPositionQueue.updateTop();
    }
    lassert(() => this.minPositionCell()!.startPosition() !== Spans.NO_MORE_POSITIONS);
    for (;;) {
      if (this.minPositionCell()!.nextStartPosition() === Spans.NO_MORE_POSITIONS) {
        this.oneExhaustedInCurrentDoc = true;
        return Spans.NO_MORE_POSITIONS;
      }
      this.spanPositionQueue.updateTop();
      if (this.atMatch()) {
        return this.minPositionCell()!.startPosition();
      }
    }
  }

  startPosition(): number {
    lassert(() => this.minPositionCell() !== null);
    return this.atFirstInCurrentDoc ? -1 : this.oneExhaustedInCurrentDoc ? Spans.NO_MORE_POSITIONS : this.minPositionCell()!.startPosition();
  }

  endPosition(): number {
    return this.atFirstInCurrentDoc ? -1 : this.oneExhaustedInCurrentDoc ? Spans.NO_MORE_POSITIONS : this.maxEndPositionCell!.endPosition();
  }

  getPayload(): Array<Uint8Array | null> | null {
    const matchPayload = new Set<Uint8Array | null>();
    for (const cell of this.subSpanCells) {
      if (cell.isPayloadAvailable()) {
        for (const p of cell.getPayload()!) matchPayload.add(p);
      }
    }
    return [...matchPayload];
  }

  isPayloadAvailable(): boolean {
    for (const cell of this.subSpanCells) {
      if (cell.isPayloadAvailable()) {
        return true;
      }
    }
    return false;
  }

  override toString(): string {
    if (this.minPositionCell() !== null) {
      return this.constructor.name + "(" + this.query.toString() + ")@" + (this.docID() + ":" + this.startPosition() + "-" + this.endPosition());
    } else {
      return this.constructor.name + "(" + this.query.toString() + ")@ ?START?";
    }
  }
}
