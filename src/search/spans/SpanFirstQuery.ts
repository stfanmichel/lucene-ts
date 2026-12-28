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

// Port of org.apache.lucene.search.spans.SpanFirstQuery (Lucene 5.2.1).

import { lassert } from "../../util/assertions.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import { AcceptStatus } from "./FilterSpans.js";
import { SpanPositionRangeQuery } from "./SpanPositionRangeQuery.js";
import type { SpanQuery } from "./SpanQuery.js";
import type { Spans } from "./Spans.js";

/** Matches spans near the beginning of a field. This class is a simple extension of {@link SpanPositionRangeQuery} in that it assumes the start to be zero and only checks the end boundary. */
export class SpanFirstQuery extends SpanPositionRangeQuery {
  /** Construct a SpanFirstQuery matching spans in <code>match</code> whose end position is less than or equal to <code>end</code>. */
  constructor(match: SpanQuery, end: number) {
    super(match, 0, end);
  }

  override acceptPosition(spans: Spans): AcceptStatus {
    lassert(
      () => spans.startPosition() !== spans.endPosition(),
      () => "start equals end: " + spans.startPosition(),
    );
    if (spans.startPosition() >= this.end) return AcceptStatus.NO_MORE_IN_CURRENT_DOC;
    else if (spans.endPosition() <= this.end) return AcceptStatus.YES;
    else return AcceptStatus.NO;
  }

  override toStringField(field: string): string {
    let buffer = "";
    buffer += "spanFirst(";
    buffer += this.match.toString(field);
    buffer += ", ";
    buffer += this.end;
    buffer += ")";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  override clone(): SpanFirstQuery {
    const spanFirstQuery = new SpanFirstQuery(this.match.clone() as SpanQuery, this.end);
    spanFirstQuery.setBoost(this.getBoost());
    return spanFirstQuery;
  }
}
