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

// Port of org.apache.lucene.search.spans.SpanPayloadCheckQuery (Lucene 5.2.1).
// Deviation: Collection<byte[]> is an array of Uint8Array; equals() compares the arrays element by identity (as Java's List.equals on byte[] does).

import { IllegalArgumentException } from "../../errors.js";
import { StringBuilder } from "../../util/StringBuilder.js";
import { ToStringUtils } from "../../util/ToStringUtils.js";
import { AcceptStatus } from "./FilterSpans.js";
import { SpanNearQuery } from "./SpanNearQuery.js";
import { SpanPositionCheckQuery } from "./SpanPositionCheckQuery.js";
import type { SpanQuery } from "./SpanQuery.js";
import type { Spans } from "./Spans.js";

/** @internal Java Arrays.equals(byte[], byte[]) */
export function bytesEquals(a: Uint8Array | null, b: Uint8Array | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** @internal identity hash replacement for a collection of byte[] (Java's would be an identity hash, i.e. not reproducible) */
export function payloadsHashCode(p: readonly (Uint8Array | null)[]): number {
  let h = 1;
  for (const b of p) {
    let eh = 0;
    if (b !== null) {
      eh = 1;
      for (const x of b) eh = (Math.imul(31, eh) + ((x << 24) >> 24)) | 0;
    }
    h = (Math.imul(31, h) + eh) | 0;
  }
  return h;
}

/** Only return those matches that have a specific payload at the given position. */
export class SpanPayloadCheckQuery extends SpanPositionCheckQuery {
  protected readonly payloadToMatch: Array<Uint8Array | null>;

  /** @param match The underlying {@link SpanQuery} to check; @param payloadToMatch The payloads to match */
  constructor(match: SpanQuery, payloadToMatch: Array<Uint8Array | null>) {
    super(match);
    if (match instanceof SpanNearQuery) {
      throw new IllegalArgumentException("SpanNearQuery not allowed");
    }
    this.payloadToMatch = payloadToMatch;
  }

  acceptPosition(spans: Spans): AcceptStatus {
    const result = spans.isPayloadAvailable();
    if (result === true) {
      const candidate = spans.getPayload()!;
      if (candidate.length === this.payloadToMatch.length) {
        // TODO: check the byte arrays are the same
        let i = 0;
        for (const candBytes of candidate) {
          if (bytesEquals(candBytes, this.payloadToMatch[i++]!) === false) {
            return AcceptStatus.NO;
          }
        }
        return AcceptStatus.YES;
      } else {
        return AcceptStatus.NO;
      }
    }
    return AcceptStatus.YES;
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

  override clone(): SpanPayloadCheckQuery {
    const result = new SpanPayloadCheckQuery(this.match.clone() as SpanQuery, this.payloadToMatch);
    result.setBoost(this.getBoost());
    return result;
  }

  override equals(o: unknown): boolean {
    if (!super.equals(o)) {
      return false;
    }
    const other = o as SpanPayloadCheckQuery;
    return this.payloadToMatch.length === other.payloadToMatch.length && this.payloadToMatch.every((p, i) => p === other.payloadToMatch[i]);
  }

  override hashCode(): number {
    let h = super.hashCode();
    h = Math.imul(h, 63) ^ payloadsHashCode(this.payloadToMatch);
    return h;
  }
}
