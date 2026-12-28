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

// Port of org.apache.lucene.search.spans.ContainSpans (Lucene 5.2.1).

import { NullPointerException } from "../../errors.js";
import { ConjunctionSpans } from "./ConjunctionSpans.js";
import { Spans } from "./Spans.js";

/** Common super class for Spans that contain other Spans (SpanContainingQuery, SpanWithinQuery). */
export abstract class ContainSpans extends ConjunctionSpans {
  /** @internal */
  sourceSpans: Spans;
  /** @internal */
  bigSpans: Spans;
  /** @internal */
  littleSpans: Spans;

  /** @internal */
  constructor(bigSpans: Spans, littleSpans: Spans, sourceSpans: Spans) {
    super([bigSpans, littleSpans]);
    if (bigSpans === null || littleSpans === null || sourceSpans === null) throw new NullPointerException();
    this.bigSpans = bigSpans;
    this.littleSpans = littleSpans;
    this.sourceSpans = sourceSpans;
  }

  startPosition(): number {
    return this.atFirstInCurrentDoc ? -1 : this.oneExhaustedInCurrentDoc ? Spans.NO_MORE_POSITIONS : this.sourceSpans.startPosition();
  }

  endPosition(): number {
    return this.atFirstInCurrentDoc ? -1 : this.oneExhaustedInCurrentDoc ? Spans.NO_MORE_POSITIONS : this.sourceSpans.endPosition();
  }

  isPayloadAvailable(): boolean {
    return this.sourceSpans.isPayloadAvailable();
  }

  getPayload(): Array<Uint8Array | null> | null {
    return this.sourceSpans.getPayload();
  }
}
