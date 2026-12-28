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

// Port of org.apache.lucene.search.spans.NearSpansOrdered (Lucene 5.2.1).

import { lassert } from "../../util/assertions.js";
import { NearSpans } from "./NearSpans.js";
import type { SpanNearQuery } from "./SpanNearQuery.js";
import { Spans } from "./Spans.js";

/**
 * A Spans that is formed from the ordered subspans of a SpanNearQuery where the subspans do not overlap and have a maximum slop between them.
 */
export class NearSpansOrdered extends NearSpans {
  protected matchDoc = -1;
  protected matchStart = -1;
  protected matchEnd = -1;

  constructor(query: SpanNearQuery, subSpans: readonly Spans[]) {
    super(query, subSpans);
    this.atFirstInCurrentDoc = true; // -1 startPosition/endPosition also at doc -1
  }

  /** @internal */
  twoPhaseCurrentDocMatches(): boolean {
    this.subSpansToFirstStartPosition();
    for (;;) {
      if (!this.stretchToOrder()) {
        return false;
      }
      if (this.shrinkToAfterShortestMatch()) {
        this.atFirstInCurrentDoc = true;
        return true;
      }
      // not a match, after shortest ordered spans
      if (this.oneExhaustedInCurrentDoc) {
        return false;
      }
    }
  }

  nextStartPosition(): number {
    if (this.atFirstInCurrentDoc) {
      this.atFirstInCurrentDoc = false;
      return this.matchStart;
    }
    for (;;) {
      if (this.oneExhaustedInCurrentDoc) {
        this.matchStart = Spans.NO_MORE_POSITIONS;
        this.matchEnd = Spans.NO_MORE_POSITIONS;
        return Spans.NO_MORE_POSITIONS;
      }
      if (!this.stretchToOrder()) {
        this.matchStart = Spans.NO_MORE_POSITIONS;
        this.matchEnd = Spans.NO_MORE_POSITIONS;
        return Spans.NO_MORE_POSITIONS;
      }
      if (this.shrinkToAfterShortestMatch()) {
        // may also leave oneExhaustedInCurrentDoc
        return this.matchStart;
      }
      // after shortest ordered spans, or oneExhausted
    }
  }

  private subSpansToFirstStartPosition(): void {
    for (const spans of this.subSpans) {
      lassert(
        () => spans.startPosition() === -1,
        () => "spans=" + spans,
      );
      spans.nextStartPosition();
      lassert(() => spans.startPosition() !== Spans.NO_MORE_POSITIONS);
    }
    this.oneExhaustedInCurrentDoc = false;
  }

  /** Order the subSpans within the same document by using nextStartPosition on all subSpans after the first as little as necessary. Return true when the subSpans could be ordered in this way, otherwise at least one is exhausted in the current doc. */
  private stretchToOrder(): boolean {
    let prevSpans = this.subSpans[0]!;
    lassert(
      () => prevSpans.startPosition() !== Spans.NO_MORE_POSITIONS,
      () => "prevSpans no start position " + prevSpans,
    );
    lassert(() => prevSpans.endPosition() !== Spans.NO_MORE_POSITIONS);
    for (let i = 1; i < this.subSpans.length; i++) {
      const spans = this.subSpans[i]!;
      lassert(() => spans.startPosition() !== Spans.NO_MORE_POSITIONS);
      lassert(() => spans.endPosition() !== Spans.NO_MORE_POSITIONS);

      while (prevSpans.endPosition() > spans.startPosition()) {
        // while overlapping spans
        if (spans.nextStartPosition() === Spans.NO_MORE_POSITIONS) {
          return false;
        }
      }
      prevSpans = spans;
    }
    return true; // all subSpans ordered and non overlapping
  }

  /** The subSpans are ordered in the same doc, so there is a possible match. Compute the slop while making the match as short as possible by using nextStartPosition on all subSpans, except the last one, in reverse order. */
  protected shrinkToAfterShortestMatch(): boolean {
    const lastSubSpans = this.subSpans[this.subSpans.length - 1]!;
    this.matchStart = lastSubSpans.startPosition();
    this.matchEnd = lastSubSpans.endPosition();

    let matchSlop = 0;
    let lastStart = this.matchStart;
    for (let i = this.subSpans.length - 2; i >= 0; i--) {
      const prevSpans = this.subSpans[i]!;

      let prevStart = prevSpans.startPosition();
      let prevEnd = prevSpans.endPosition();
      for (;;) {
        // prevSpans nextStartPosition until after (lastStart, lastEnd)
        if (prevSpans.nextStartPosition() === Spans.NO_MORE_POSITIONS) {
          this.oneExhaustedInCurrentDoc = true;
          break; // Check remaining subSpans for match.
        }
        const ppStart = prevSpans.startPosition();
        const ppEnd = prevSpans.endPosition();
        if (ppEnd > lastStart) {
          // if overlapping spans
          break; // Check remaining subSpans.
        }
        // prevSpans still before (lastStart, lastEnd)
        prevStart = ppStart;
        prevEnd = ppEnd;
      }

      lassert(() => prevStart <= this.matchStart);
      if (this.matchStart > prevEnd) {
        // Only non overlapping spans add to slop.
        matchSlop += this.matchStart - prevEnd;
      }
      /* Do not break on (matchSlop > allowedSlop) here to make sure that on return the first subSpans has nextStartPosition called. */
      this.matchStart = prevStart;
      lastStart = prevStart;
    }
    const match = matchSlop <= this.allowedSlop;
    return match; // ordered and allowed slop
  }

  startPosition(): number {
    return this.atFirstInCurrentDoc ? -1 : this.matchStart;
  }

  endPosition(): number {
    return this.atFirstInCurrentDoc ? -1 : this.matchEnd;
  }

  /** Payloads are not collected by this class. */
  getPayload(): Array<Uint8Array | null> | null {
    return null;
  }

  isPayloadAvailable(): boolean {
    return false;
  }

  override toString(): string {
    return "NearSpansOrdered(" + this.query.toString() + ")@" + this.docID() + ": " + this.startPosition() + " - " + this.endPosition();
  }
}
