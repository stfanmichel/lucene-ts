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

// Port of org.apache.lucene.util.automaton.StatePair (Lucene 5.2.1).

/** Pair of states. */
export class StatePair {
  /** @internal */
  s: number;
  /** First state of the pair. */
  s1: number;
  /** Second state of the pair. */
  s2: number;

  constructor(s: number, s1: number, s2: number);
  constructor(s1: number, s2: number);
  constructor(a: number, b: number, c?: number) {
    if (c === undefined) {
      this.s1 = a;
      this.s2 = b;
      this.s = -1;
    } else {
      this.s = a;
      this.s1 = b;
      this.s2 = c;
    }
  }

  /** Checks for equality (only the pair of states is compared). */
  equals(obj: unknown): boolean {
    if (obj instanceof StatePair) {
      return obj.s1 === this.s1 && obj.s2 === this.s2;
    } else return false;
  }

  hashCode(): number {
    return this.s1 ^ this.s2;
  }

  /** key for JS Map/Set based on value equality */
  key(): string {
    return this.s1 + "," + this.s2;
  }

  toString(): string {
    return "StatePair(s1=" + this.s1 + " s2=" + this.s2 + ")";
  }
}
