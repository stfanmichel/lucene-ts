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

// Port of org.apache.lucene.util.automaton.SortedIntSet (Lucene 5.2.1).
// Deviation: the TreeMap<Integer,Integer> is a JS Map whose keys are sorted on demand in computeHash().

import { lassert } from "../assertions.js";
import { ArrayUtil } from "../ArrayUtil.js";
import { RamUsageEstimator } from "../RamUsageEstimator.js";

/** Just holds a set of int[] states, plus a corresponding int[] count per state. Used by determinize. */
export class SortedIntSet {
  values: Int32Array;
  counts: Int32Array;
  upto = 0;
  private hashCode_ = 0;

  // If we hold more than this many states, we switch from O(N^2) insertion sort to O(N log N) TreeMap
  private static readonly TREE_MAP_CUTOVER = 30;

  private readonly map = new Map<number, number>();

  private useTreeMap = false;

  state = 0;

  constructor(capacity: number) {
    this.values = new Int32Array(capacity);
    this.counts = new Int32Array(capacity);
  }

  // Adds this state to the set
  incr(num: number): void {
    if (this.useTreeMap) {
      const val = this.map.get(num);
      if (val === undefined) {
        this.map.set(num, 1);
      } else {
        this.map.set(num, 1 + val);
      }
      return;
    }

    if (this.upto === this.values.length) {
      this.values = ArrayUtil.grow(this.values, 1 + this.upto);
      this.counts = ArrayUtil.grow(this.counts, 1 + this.upto);
    }

    for (let i = 0; i < this.upto; i++) {
      if (this.values[i] === num) {
        this.counts[i]!++;
        return;
      } else if (num < this.values[i]!) {
        // insert here
        let j = this.upto - 1;
        while (j >= i) {
          this.values[1 + j] = this.values[j]!;
          this.counts[1 + j] = this.counts[j]!;
          j--;
        }
        this.values[i] = num;
        this.counts[i] = 1;
        this.upto++;
        return;
      }
    }

    // append
    this.values[this.upto] = num;
    this.counts[this.upto] = 1;
    this.upto++;

    if (this.upto === SortedIntSet.TREE_MAP_CUTOVER) {
      this.useTreeMap = true;
      for (let i = 0; i < this.upto; i++) {
        this.map.set(this.values[i]!, this.counts[i]!);
      }
    }
  }

  // Removes this state from the set, if count decrs to 0
  decr(num: number): void {
    if (this.useTreeMap) {
      const count = this.map.get(num)!;
      if (count === 1) {
        this.map.delete(num);
      } else {
        this.map.set(num, count - 1);
      }
      // Fall back to simple arrays once we touch zero again
      if (this.map.size === 0) {
        this.useTreeMap = false;
        this.upto = 0;
      }
      return;
    }

    for (let i = 0; i < this.upto; i++) {
      if (this.values[i] === num) {
        this.counts[i]!--;
        if (this.counts[i] === 0) {
          const limit = this.upto - 1;
          while (i < limit) {
            this.values[i] = this.values[i + 1]!;
            this.counts[i] = this.counts[i + 1]!;
            i++;
          }
          this.upto = limit;
        }
        return;
      }
    }
    lassert(() => false);
  }

  computeHash(): void {
    if (this.useTreeMap) {
      if (this.map.size > this.values.length) {
        const size = ArrayUtil.oversize(this.map.size, RamUsageEstimator.NUM_BYTES_INT);
        this.values = new Int32Array(size);
        this.counts = new Int32Array(size);
      }
      this.hashCode_ = this.map.size;
      this.upto = 0;
      for (const state of [...this.map.keys()].sort((a, b) => a - b)) {
        this.hashCode_ = (Math.imul(683, this.hashCode_) + state) | 0;
        this.values[this.upto++] = state;
      }
    } else {
      this.hashCode_ = this.upto;
      for (let i = 0; i < this.upto; i++) {
        this.hashCode_ = (Math.imul(683, this.hashCode_) + this.values[i]!) | 0;
      }
    }
  }

  freeze(state: number): FrozenIntSet {
    const c = this.values.slice(0, this.upto);
    return new FrozenIntSet(c, this.hashCode_, state);
  }

  hashCode(): number {
    return this.hashCode_;
  }

  /** value-equality key (the number of states followed by the states) */
  key(): string {
    return this.values.subarray(0, this.upto).join(",");
  }

  toString(): string {
    let sb = "[";
    for (let i = 0; i < this.upto; i++) {
      if (i > 0) {
        sb += " ";
      }
      sb += this.values[i] + ":" + this.counts[i];
    }
    sb += "]";
    return sb;
  }
}

/** An immutable snapshot of a {@link SortedIntSet}. */
export class FrozenIntSet {
  readonly values: Int32Array;
  readonly hashCode_: number;
  readonly state: number;

  constructor(values: Int32Array, hashCode: number, state: number);
  constructor(num: number, state: number);
  constructor(a: Int32Array | number, b: number, c?: number) {
    if (typeof a === "number") {
      this.values = Int32Array.of(a);
      this.state = b;
      this.hashCode_ = (683 + a) | 0;
    } else {
      this.values = a;
      this.hashCode_ = b;
      this.state = c!;
    }
  }

  hashCode(): number {
    return this.hashCode_;
  }

  key(): string {
    return this.values.join(",");
  }

  toString(): string {
    return "[" + [...this.values].join(" ") + "]";
  }
}
