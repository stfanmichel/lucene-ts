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

// Port of org.apache.lucene.search.spans.SpanContainingQuery (Lucene 5.2.1).
// Deviation: the Java anonymous ContainSpans returned by getSpans is the module-private class ContainingSpans.

import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Bits } from "../../util/Bits.js";
import { lassert } from "../../util/assertions.js";
import { ContainSpans } from "./ContainSpans.js";
import { SpanContainQuery } from "./SpanContainQuery.js";
import type { SpanQuery } from "./SpanQuery.js";
import { Spans } from "./Spans.js";
import type { TermContextMap } from "./TermContextMap.js";

class ContainingSpans extends ContainSpans {
  /** @internal */
  twoPhaseCurrentDocMatches(): boolean {
    this.oneExhaustedInCurrentDoc = false;
    lassert(() => this.littleSpans.startPosition() === -1);
    while (this.bigSpans.nextStartPosition() !== Spans.NO_MORE_POSITIONS) {
      while (this.littleSpans.startPosition() < this.bigSpans.startPosition()) {
        if (this.littleSpans.nextStartPosition() === Spans.NO_MORE_POSITIONS) {
          this.oneExhaustedInCurrentDoc = true;
          return false;
        }
      }
      if (this.bigSpans.endPosition() >= this.littleSpans.endPosition()) {
        this.atFirstInCurrentDoc = true;
        return true;
      }
    }
    this.oneExhaustedInCurrentDoc = true;
    return false;
  }

  nextStartPosition(): number {
    if (this.atFirstInCurrentDoc) {
      this.atFirstInCurrentDoc = false;
      return this.bigSpans.startPosition();
    }
    while (this.bigSpans.nextStartPosition() !== Spans.NO_MORE_POSITIONS) {
      while (this.littleSpans.startPosition() < this.bigSpans.startPosition()) {
        if (this.littleSpans.nextStartPosition() === Spans.NO_MORE_POSITIONS) {
          this.oneExhaustedInCurrentDoc = true;
          return Spans.NO_MORE_POSITIONS;
        }
      }
      if (this.bigSpans.endPosition() >= this.littleSpans.endPosition()) {
        return this.bigSpans.startPosition();
      }
    }
    this.oneExhaustedInCurrentDoc = true;
    return Spans.NO_MORE_POSITIONS;
  }
}

/** Keep matches that contain another Spans. */
export class SpanContainingQuery extends SpanContainQuery {
  /** Construct a SpanContainingQuery matching spans from <code>big</code> that contain at least one spans from <code>little</code>. This query has the boost of <code>big</code>. */
  constructor(big: SpanQuery, little: SpanQuery) {
    super(big, little, big.getBoost());
  }

  toStringField(field: string): string {
    return this.toStringWithName(field, "SpanContaining");
  }

  override clone(): SpanContainingQuery {
    return new SpanContainingQuery(this.big.clone() as SpanQuery, this.little.clone() as SpanQuery);
  }

  getSpans(context: LeafReaderContext, acceptDocs: Bits | null, termContexts: TermContextMap): Spans | null {
    const containerContained = this.prepareConjunction(context, acceptDocs, termContexts);
    if (containerContained === null) {
      return null;
    }

    const big = containerContained[0]!;
    const little = containerContained[1]!;

    return new ContainingSpans(big, little, big);
  }
}
