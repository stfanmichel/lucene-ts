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

// Port of org.apache.lucene.search.spans.Spans (Lucene 5.2.1).

import { DocIdSetIterator } from "../DocIdSetIterator.js";
import type { TwoPhaseIterator } from "../TwoPhaseIterator.js";

/** Iterates through combinations of start/end positions per-doc. Each start/end position represents a range of term positions within the current document. */
export abstract class Spans extends DocIdSetIterator {
  static readonly NO_MORE_POSITIONS = 2147483647;

  /** Returns the next start position for the current doc. There is always at least one start/end position per doc. After the last start/end position at the current doc this returns {@link #NO_MORE_POSITIONS}. */
  abstract nextStartPosition(): number;

  /** Returns the start position in the current doc, or -1 when {@link #nextStartPosition} was not yet called on the current doc. */
  abstract startPosition(): number;

  /** Returns the end position for the current start position, or -1 when {@link #nextStartPosition} was not yet called on the current doc. */
  abstract endPosition(): number;

  /** Return the payloads for the current span (byte[] elements; an element may be null). */
  abstract getPayload(): Array<Uint8Array | null> | null;

  /** Checks if a payload can be loaded at this position. */
  abstract isPayloadAvailable(): boolean;

  /** Optional method: Return a {@link TwoPhaseIterator} view of this {@link Spans}. */
  asTwoPhaseIterator(): TwoPhaseIterator | null {
    return null;
  }

  override toString(): string {
    let sb = "";
    sb += this.constructor.name;
    sb += "(doc=" + this.docID();
    sb += ",start=" + this.startPosition();
    sb += ",end=" + this.endPosition();
    sb += ")";
    return sb;
  }
}
