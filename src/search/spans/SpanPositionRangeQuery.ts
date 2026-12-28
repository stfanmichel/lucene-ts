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

// Port of org.apache.lucene.search.spans.SpanPositionRangeQuery (Lucene 5.2.1).

import { lassert } from "../../util/assertions.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import { AcceptStatus } from "./FilterSpans.js";
import type { SpanQuery } from "./SpanQuery.js";
import { SpanPositionCheckQuery } from "./SpanPositionCheckQuery.js";
import type { Spans } from "./Spans.js";

/** Checks to see if the {@link #getMatch()} lies between a start and end position. */
export class SpanPositionRangeQuery extends SpanPositionCheckQuery {
  protected start: number;
  protected end: number;

  constructor(match: SpanQuery, start: number, end: number) {
    super(match);
    this.start = start | 0;
    this.end = end | 0;
  }

  acceptPosition(spans: Spans): AcceptStatus {
    lassert(() => spans.startPosition() !== spans.endPosition());
    const res = spans.startPosition() >= this.end ? AcceptStatus.NO_MORE_IN_CURRENT_DOC : spans.startPosition() >= this.start && spans.endPosition() <= this.end ? AcceptStatus.YES : AcceptStatus.NO;
    return res;
  }

  /** @return The minimum position permitted in a match */
  getStart(): number {
    return this.start;
  }

  /** @return the maximum end position permitted in a match. */
  getEnd(): number {
    return this.end;
  }

  toStringField(field: string): string {
    let buffer = "";
    buffer += "spanPosRange(";
    buffer += this.match.toString(field);
    buffer += ", " + this.start + ", ";
    buffer += this.end;
    buffer += ")";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  override clone(): SpanPositionRangeQuery {
    const result = new SpanPositionRangeQuery(this.match.clone() as SpanQuery, this.start, this.end);
    result.setBoost(this.getBoost());
    return result;
  }

  override equals(o: unknown): boolean {
    if (!super.equals(o)) {
      return false;
    }
    const other = o as SpanPositionRangeQuery;
    return this.end === other.end && this.start === other.start;
  }

  override hashCode(): number {
    let h = super.hashCode() ^ this.end;
    h = Math.imul(h, 127) ^ this.start;
    return h;
  }
}
