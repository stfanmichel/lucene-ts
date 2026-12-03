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

// Port of org.apache.lucene.index.MultiBits (Lucene 5.2.1).

import type { Bits } from "../util/Bits.js";
import { lassert } from "../util/assertions.js";
import type { ReaderSlice } from "./ReaderSlice.js";
import { ReaderUtil } from "./ReaderUtil.js";

/** Concatenates multiple Bits together, on every lookup. <p><b>NOTE</b>: This is very costly, as every lookup must do a binary search to locate the right sub-reader. @lucene.experimental */
export class MultiBits implements Bits {
  private readonly subs: (Bits | null)[];

  // length is 1+subs.length (the last entry has the maxDoc):
  private readonly starts: Int32Array;

  private readonly defaultValue: boolean;

  constructor(subs: (Bits | null)[], starts: ArrayLike<number>, defaultValue: boolean) {
    lassert(() => starts.length === 1 + subs.length);
    this.subs = subs;
    this.starts = Int32Array.from(starts as ArrayLike<number>);
    this.defaultValue = defaultValue;
  }

  private checkLength(reader: number, doc: number): boolean {
    const length = this.starts[1 + reader] - this.starts[reader];
    lassert(() => doc - this.starts[reader] < length, () => "doc=" + doc + " reader=" + reader + " starts[reader]=" + this.starts[reader] + " length=" + length);
    return true;
  }

  get(doc: number): boolean {
    const reader = ReaderUtil.subIndex(doc, this.starts);
    lassert(() => reader !== -1);
    const bits = this.subs[reader];
    if (bits === null) {
      return this.defaultValue;
    } else {
      lassert(() => this.checkLength(reader, doc));
      return bits.get(doc - this.starts[reader]);
    }
  }

  toString(): string {
    let b = this.subs.length + " subs: ";
    for (let i = 0; i < this.subs.length; i++) {
      if (i !== 0) {
        b += "; ";
      }
      if (this.subs[i] === null) {
        b += "s=" + this.starts[i] + " l=null";
      } else {
        b += "s=" + this.starts[i] + " l=" + this.subs[i]!.length() + " b=" + this.subs[i];
      }
    }
    b += " end=" + this.starts[this.subs.length];
    return b;
  }

  /**
   * Returns a SubResult: when the slice exactly matches one of the subs, <code>matches</code> is true and
   * <code>result</code> is that sub's Bits.
   */
  getMatchingSub(slice: ReaderSlice): SubResult {
    const reader = ReaderUtil.subIndex(slice.start, this.starts);
    lassert(() => reader !== -1);
    lassert(() => reader < this.subs.length, () => "slice=" + slice + " starts[-1]=" + this.starts[this.starts.length - 1]);
    const subResult: SubResult = { matches: false, result: null };
    if (this.starts[reader] === slice.start && this.starts[1 + reader] === slice.start + slice.length) {
      subResult.matches = true;
      subResult.result = this.subs[reader];
    } else {
      subResult.matches = false;
    }
    return subResult;
  }

  length(): number {
    return this.starts[this.starts.length - 1];
  }
}

/** Holds a {@link Bits} for a sub slice of a {@link MultiBits}. */
export interface SubResult {
  matches: boolean;
  result: Bits | null;
}
