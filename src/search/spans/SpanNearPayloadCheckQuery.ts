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

// Port of org.apache.lucene.search.spans.SpanNearPayloadCheckQuery (Lucene 5.2.1).
// Deviation: Collection<byte[]> is an array of Uint8Array; equals() compares the arrays element by identity.

import { NullPointerException } from "../../errors.js";
import { StringBuilder } from "../../util/StringBuilder.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import { AcceptStatus } from "./FilterSpans.js";
import type { SpanNearQuery } from "./SpanNearQuery.js";
import { bytesEquals, payloadsHashCode } from "./SpanPayloadCheckQuery.js";
import { SpanPositionCheckQuery } from "./SpanPositionCheckQuery.js";
import type { Spans } from "./Spans.js";

/** Only return those matches that have a specific payload at the given position. */
export class SpanNearPayloadCheckQuery extends SpanPositionCheckQuery {
  protected readonly payloadToMatch: Array<Uint8Array | null>;

  /** @param match The underlying {@link SpanQuery} to check; @param payloadToMatch The payloads to match */
  constructor(match: SpanNearQuery, payloadToMatch: Array<Uint8Array | null>) {
    super(match);
    if (payloadToMatch === null || payloadToMatch === undefined) throw new NullPointerException();
    this.payloadToMatch = payloadToMatch;
  }

  acceptPosition(spans: Spans): AcceptStatus {
    const result = spans.isPayloadAvailable();
    if (result === true) {
      const candidate = spans.getPayload()!;
      if (candidate.length === this.payloadToMatch.length) {
        // TODO: check the byte arrays are the same
        // hmm, can't rely on order here
        let matches = 0;
        for (const candBytes of candidate) {
          // Unordered
          for (const payBytes of this.payloadToMatch) {
            if (bytesEquals(candBytes, payBytes) === true) {
              matches++;
              break;
            }
          }
        }
        if (matches === this.payloadToMatch.length) {
          // we've verified all the bytes
          return AcceptStatus.YES;
        } else {
          return AcceptStatus.NO;
        }
      } else {
        return AcceptStatus.NO;
      }
    }
    return AcceptStatus.NO;
  }

  toStringField(field: string): string {
    const buffer = new StringBuilder();
    buffer.append("spanPayCheck(");
    buffer.append(this.match.toString(field));
    buffer.append(", payloadRef: ");
    for (const bytes of this.payloadToMatch) {
      ToStringUtils.byteArray(buffer, bytes!);
      buffer.append(";");
    }
    buffer.append(")");
    buffer.append(ToStringUtils.boost(this.getBoost()));
    return buffer.toString();
  }

  override clone(): SpanNearPayloadCheckQuery {
    const result = new SpanNearPayloadCheckQuery(this.match.clone() as SpanNearQuery, this.payloadToMatch);
    result.setBoost(this.getBoost());
    return result;
  }

  override equals(o: unknown): boolean {
    if (!super.equals(o)) {
      return false;
    }
    const other = o as SpanNearPayloadCheckQuery;
    return this.payloadToMatch.length === other.payloadToMatch.length && this.payloadToMatch.every((p, i) => p === other.payloadToMatch[i]);
  }

  override hashCode(): number {
    let h = super.hashCode();
    h = Math.imul(h, 15) ^ payloadsHashCode(this.payloadToMatch);
    return h;
  }
}
