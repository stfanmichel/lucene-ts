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

// Port of org.apache.lucene.search.similarities.DefaultSimilarity (Lucene 5.2.1).

import type { FieldInvertState } from "../../index/FieldInvertState.js";
import type { BytesRef } from "../../util/BytesRef.js";
import { SmallFloat } from "../../util/SmallFloat.js";
import { TFIDFSimilarity } from "./TFIDFSimilarity.js";

const f = Math.fround;

/** Cache of decoded bytes. */
const NORM_TABLE: number[] = new Array<number>(256);
for (let i = 0; i < 256; i++) {
  NORM_TABLE[i] = SmallFloat.byte315ToFloat(i);
}

/**
 * Expert: Default scoring implementation which {@link #encodeNormValue(float) encodes} norm values as a single byte
 * before being stored. At search time, the norm byte value is read from the index {@link org.apache.lucene.store.Directory directory} and {@link #decodeNormValue(long) decoded} back to a float <i>norm</i> value.
 */
export class DefaultSimilarity extends TFIDFSimilarity {
  /** Sole constructor: parameter-free */
  constructor() {
    super();
  }

  /** Implemented as <code>overlap / maxOverlap</code>. */
  override coord(overlap: number, maxOverlap: number): number {
    return f(overlap / f(maxOverlap));
  }

  /** Implemented as <code>1/sqrt(sumOfSquaredWeights)</code>. */
  override queryNorm(sumOfSquaredWeights: number): number {
    return f(1.0 / Math.sqrt(sumOfSquaredWeights));
  }

  /** Encodes a normalization factor for storage in an index. The encoding uses a three-bit mantissa, a five-bit exponent, and the zero-exponent point at 15, thus representing values from around 7x10^9 to 2x10^-9 with about one significant decimal digit of accuracy. */
  encodeNormValue(f: number): bigint {
    // Java: (byte) cast, then widened to long (sign-extended)
    return BigInt.asIntN(8, BigInt(SmallFloat.floatToByte315(f)));
  }

  /** Decodes the norm value, assuming it is a single byte. */
  decodeNormValue(norm: bigint): number {
    return NORM_TABLE[Number(norm & 0xffn)]!; // & 0xFF maps negative bytes to positive above 127
  }

  /** Implemented as <code>state.getBoost()*lengthNorm(numTerms)</code>, where <code>numTerms</code> is {@link FieldInvertState#getLength()} if {@link #setDiscountOverlaps} is false, else it's {@link FieldInvertState#getLength()} - {@link FieldInvertState#getNumOverlap()}. */
  lengthNorm(state: FieldInvertState): number {
    let numTerms: number;
    if (this.discountOverlaps) numTerms = state.getLength() - state.getNumOverlap();
    else numTerms = state.getLength();
    return f(state.getBoost() * f(1.0 / Math.sqrt(numTerms)));
  }

  /** Implemented as <code>sqrt(freq)</code>. */
  tf(freq: number): number {
    return f(Math.sqrt(freq));
  }

  /** Implemented as <code>1 / (distance + 1)</code>. */
  sloppyFreq(distance: number): number {
    return f(1.0 / f(distance + 1));
  }

  /** The default implementation returns <code>1</code> */
  scorePayload(_doc: number, _start: number, _end: number, _payload: BytesRef | null): number {
    return 1;
  }

  /** Implemented as <code>log(numDocs/(docFreq+1)) + 1</code>. */
  idf(docFreq: number, numDocs: number): number {
    return f(Math.log(numDocs / (docFreq + 1)) + 1.0);
  }

  /** True if overlap tokens (tokens with a position of increment of zero) are discounted from the document's length. */
  protected discountOverlaps = true;

  /** Determines whether overlap tokens (Tokens with 0 position increment) are ignored when computing norm. By default this is true, meaning overlap tokens do not count when computing norms. */
  setDiscountOverlaps(v: boolean): void {
    this.discountOverlaps = v;
  }

  /** Returns true if overlap tokens are discounted from the document's length. */
  getDiscountOverlaps(): boolean {
    return this.discountOverlaps;
  }

  override toString(): string {
    return "DefaultSimilarity";
  }
}
