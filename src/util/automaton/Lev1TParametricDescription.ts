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
// Port of org.apache.lucene.util.automaton.Lev1TParametricDescription (Lucene 5.2.1).
// The following code was generated with the moman/finenight pkg (MIT License).
// Generated from the Java tables; 64-bit longs are stored as (low, high) int32 pairs.

import { ParametricDescription } from "./ParametricDescription.js";

// 2 bits per value
const toStates0 = new Int32Array([2,0]);

// 1 bits per value
const offsetIncrs0 = new Int32Array([0,0]);

// 2 bits per value
const toStates1 = new Int32Array([2627,0]);

// 1 bits per value
const offsetIncrs1 = new Int32Array([56,0]);

// 3 bits per value
const toStates2 = new Int32Array([-2112618493,877873428,109,0]);

// 2 bits per value
const offsetIncrs2 = new Int32Array([1436680192,21845]);

// 3 bits per value
const toStates3 = new Int32Array([-1878261757,559024212,1161073005,1531779490,55860,0]);

// 2 bits per value
const offsetIncrs3 = new Int32Array([553385984,1431678474,1431655765,0]);

/** Parametric description for generating a Levenshtein automaton of degree 1 with transpositions as primitive edits */
export class Lev1TParametricDescription extends ParametricDescription {
  constructor(w: number) {
    super(w, 1, new Int32Array([0,1,0,-1,-1,-1]));
  }

  transition(absState: number, position: number, vector: number): number {
    const w = this.w;
    // decode absState -> state, offset
    let state = Math.trunc(absState / (w + 1));
    let offset = absState % (w + 1);

    if (position === w) {
      if (state < 2) {
        const loc = vector * 2 + state;
        offset += this.unpack(offsetIncrs0, loc, 1);
        state = this.unpack(toStates0, loc, 2) - 1;
      }
    } else if (position === w-1) {
      if (state < 3) {
        const loc = vector * 3 + state;
        offset += this.unpack(offsetIncrs1, loc, 1);
        state = this.unpack(toStates1, loc, 2) - 1;
      }
    } else if (position === w-2) {
      if (state < 6) {
        const loc = vector * 6 + state;
        offset += this.unpack(offsetIncrs2, loc, 2);
        state = this.unpack(toStates2, loc, 3) - 1;
      }
    } else {
      if (state < 6) {
        const loc = vector * 6 + state;
        offset += this.unpack(offsetIncrs3, loc, 2);
        state = this.unpack(toStates3, loc, 3) - 1;
      }
    }

    if (state === -1) {
      // null state
      return -1;
    }
    // translate back to abs
    return state * (w + 1) + offset;
  }
}
