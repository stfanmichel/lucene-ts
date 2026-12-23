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
// Port of org.apache.lucene.util.automaton.LevenshteinAutomata.ParametricDescription (Lucene 5.2.1).

/** A ParametricDescription describes the structure of a Levenshtein DFA for some degree n. */
export abstract class ParametricDescription {
  protected readonly w: number;
  protected readonly n: number;
  private readonly minErrors: Int32Array;

  constructor(w: number, n: number, minErrors: Int32Array) {
    this.w = w;
    this.n = n;
    this.minErrors = minErrors;
  }

  /** Return the number of states needed to compute a Levenshtein DFA */
  size(): number {
    return this.minErrors.length * (this.w + 1);
  }

  /** Returns true if the state in any Levenshtein DFA is an accept state (final state). */
  isAccept(absState: number): boolean {
    // decode absState -> state, offset
    const state = Math.trunc(absState / (this.w + 1));
    const offset = absState % (this.w + 1);
    return this.w - offset + this.minErrors[state] <= this.n;
  }

  /** Returns the position in the input word for a given state. */
  getPosition(absState: number): number {
    return absState % (this.w + 1);
  }

  /** Returns the state number for a transition from the given state, assuming position and characteristic vector vector */
  abstract transition(state: number, position: number, vector: number): number;

  /** @internal Reads bitsPerValue bits at value index `index`; data holds 64-bit words as (low, high) int32 pairs. */
  protected unpack(data: Int32Array, index: number, bitsPerValue: number): number {
    const bitLoc = bitsPerValue * index;
    const dataLoc = (bitLoc >> 6) << 1;
    const bitStart = bitLoc & 63;
    const mask = (1 << bitsPerValue) - 1;
    if (bitStart + bitsPerValue <= 64) {
      if (bitStart >= 32) return (data[dataLoc + 1] >>> (bitStart - 32)) & mask;
      if (bitStart + bitsPerValue <= 32) return (data[dataLoc] >>> bitStart) & mask;
      return ((data[dataLoc] >>> bitStart) | (data[dataLoc + 1] << (32 - bitStart))) & mask;
    }
    const part = 64 - bitStart; // bitStart >= 33 here since bitsPerValue < 32
    const lowPart = data[dataLoc + 1] >>> (bitStart - 32);
    const hiPart = data[dataLoc + 2] & ((1 << (bitsPerValue - part)) - 1);
    return lowPart + hiPart * (1 << part);
  }
}
