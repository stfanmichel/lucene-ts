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

// Port of org.apache.lucene.search.spans.NearSpansPayloadOrdered (Lucene 5.2.1).
// Deviation: the Java HashSet<byte[]> (identity semantics) is a JS Set<Uint8Array | null> (also identity).

import { lassert } from "../../util/assertions.js";
import { NearSpansOrdered } from "./NearSpansOrdered.js";
import type { SpanNearQuery } from "./SpanNearQuery.js";
import { Spans } from "./Spans.js";

/** A Spans that is formed from the ordered subspans of a SpanNearQuery where the subspans do not overlap and have a maximum slop between them and that collects the payloads. */
export class NearSpansPayloadOrdered extends NearSpansOrdered {
  private readonly matchPayload: Array<Uint8Array | null>;
  private readonly possibleMatchPayloads: Set<Uint8Array | null>;

  constructor(query: SpanNearQuery, subSpans: readonly Spans[]) {
    super(query, subSpans);
    this.matchPayload = [];
    this.possibleMatchPayloads = new Set();
  }

  /** The subSpans are ordered in the same doc, so there is a possible match. Compute the slop while making the match as short as possible by using nextStartPosition on all subSpans, except the last one, in reverse order. Also collect the payloads. */
  protected override shrinkToAfterShortestMatch(): boolean {
    const lastSubSpans = this.subSpans[this.subSpans.length - 1]!;
    this.matchStart = lastSubSpans.startPosition();
    this.matchEnd = lastSubSpans.endPosition();

    this.matchPayload.length = 0;
    this.possibleMatchPayloads.clear();

    if (lastSubSpans.isPayloadAvailable()) {
      for (const p of lastSubSpans.getPayload()!) this.possibleMatchPayloads.add(p);
    }

    let possiblePayload: Array<Uint8Array | null> | null = null;

    let matchSlop = 0;
    let lastStart = this.matchStart;
    for (let i = this.subSpans.length - 2; i >= 0; i--) {
      const prevSpans = this.subSpans[i]!;
      if (prevSpans.isPayloadAvailable()) {
        possiblePayload = [...prevSpans.getPayload()!];
      }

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
        if (prevSpans.isPayloadAvailable()) {
          const payload = prevSpans.getPayload()!;
          if (possiblePayload === null) {
            possiblePayload = [];
          } else {
            possiblePayload.length = 0;
          }
          possiblePayload.push(...payload);
        }
      }

      if (possiblePayload !== null) {
        for (const p of possiblePayload) this.possibleMatchPayloads.add(p);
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

    if (match && this.possibleMatchPayloads.size > 0) {
      this.matchPayload.push(...this.possibleMatchPayloads);
    }

    return match; // ordered and allowed slop
  }

  override getPayload(): Array<Uint8Array | null> | null {
    return this.matchPayload;
  }

  override isPayloadAvailable(): boolean {
    return this.matchPayload.length !== 0;
  }

  override toString(): string {
    return "NearSpansPayloadOrdered(" + this.query.toString() + ")@" + this.docID() + ": " + this.startPosition() + " - " + this.endPosition();
  }
}
