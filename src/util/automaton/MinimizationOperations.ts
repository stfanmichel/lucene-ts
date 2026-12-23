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

// Port of org.apache.lucene.util.automaton.MinimizationOperations (Lucene 5.2.1).
// Deviation: java.util.HashSet<Integer> partitions use JavaIntHashSet to reproduce Java's iteration order.

import { Automaton } from "./Automaton.js";
import { JavaBitSet } from "../JavaBitSet.js";
import { JavaIntHashSet } from "./JavaIntHashSet.js";
import { Operations } from "./Operations.js";
import { Transition } from "./Transition.js";

const MIN_CODE_POINT = 0;
const MAX_CODE_POINT = 0x10ffff;

class IntPair {
  constructor(
    readonly n1: number,
    readonly n2: number,
  ) {}
}

class StateList {
  size = 0;
  first: StateListNode | null = null;
  last: StateListNode | null = null;

  add(q: number): StateListNode {
    return new StateListNode(q, this);
  }
}

class StateListNode {
  readonly q: number;
  next: StateListNode | null = null;
  prev: StateListNode | null = null;
  readonly sl: StateList;

  constructor(q: number, sl: StateList) {
    this.q = q;
    this.sl = sl;
    if (sl.size++ === 0) sl.first = sl.last = this;
    else {
      sl.last!.next = this;
      this.prev = sl.last;
      sl.last = this;
    }
  }

  remove(): void {
    this.sl.size--;
    if (this.sl.first === this) this.sl.first = this.next;
    else this.prev!.next = this.next;
    if (this.sl.last === this) this.sl.last = this.prev;
    else this.next!.prev = this.prev;
  }
}

/** Operations for minimizing automata. */
export const MinimizationOperations = {
  /** Minimizes (and determinizes if not already deterministic) the given automaton using Hopcroft's algorithm. */
  minimize(a: Automaton, maxDeterminizedStates: number): Automaton {
    if (a.getNumStates() === 0 || (a.isAccept(0) === false && a.getNumTransitions(0) === 0)) {
      // Fastmatch for common case
      return new Automaton();
    }
    a = Operations.determinize(a, maxDeterminizedStates);
    // a.writeDot("adet");
    if (a.getNumTransitions(0) === 1) {
      const t = new Transition();
      a.getTransition(0, 0, t);
      if (t.dest === 0 && t.min === MIN_CODE_POINT && t.max === MAX_CODE_POINT) {
        // Accepts all strings
        return a;
      }
    }
    a = Operations.totalize(a);
    // a.writeDot("atot");

    // initialize data structures
    const sigma = a.getStartPoints();
    const sigmaLen = sigma.length;
    const statesLen = a.getNumStates();

    const reverse: Array<Array<number[] | undefined>> = new Array(statesLen);
    for (let q = 0; q < statesLen; q++) reverse[q] = new Array<number[] | undefined>(sigmaLen);
    const partition: JavaIntHashSet[] = new Array<JavaIntHashSet>(statesLen);
    const splitblock: number[][] = new Array<number[]>(statesLen);
    const block = new Int32Array(statesLen);
    const active: StateList[][] = new Array(statesLen);
    const active2: Array<Array<StateListNode | null>> = new Array(statesLen);
    for (let q = 0; q < statesLen; q++) {
      active[q] = new Array<StateList>(sigmaLen);
      active2[q] = new Array<StateListNode | null>(sigmaLen).fill(null);
    }
    const pending: IntPair[] = [];
    let pendingHead = 0;
    const pending2 = new JavaBitSet(sigmaLen * statesLen);
    const split = new JavaBitSet(statesLen);
    const refine = new JavaBitSet(statesLen);
    const refine2 = new JavaBitSet(statesLen);
    for (let q = 0; q < statesLen; q++) {
      splitblock[q] = [];
      partition[q] = new JavaIntHashSet();
      for (let x = 0; x < sigmaLen; x++) {
        active[q]![x] = new StateList();
      }
    }
    // find initial partition and reverse edges
    for (let q = 0; q < statesLen; q++) {
      const j = a.isAccept(q) ? 0 : 1;
      partition[j]!.add(q);
      block[q] = j;
      for (let x = 0; x < sigmaLen; x++) {
        const r = reverse[a.step(q, sigma[x]!)]!;
        if (r[x] === undefined) {
          r[x] = [];
        }
        r[x]!.push(q);
      }
    }
    // initialize active sets
    for (let j = 0; j <= 1; j++) {
      for (let x = 0; x < sigmaLen; x++) {
        for (const q of partition[j]!.toArray()) {
          if (reverse[q]![x] !== undefined) {
            active2[q]![x] = active[j]![x]!.add(q);
          }
        }
      }
    }

    // initialize pending
    for (let x = 0; x < sigmaLen; x++) {
      const j = active[0]![x]!.size <= active[1]![x]!.size ? 0 : 1;
      pending.push(new IntPair(j, x));
      pending2.set(x * statesLen + j);
    }

    // process pending until fixed point
    let k = 2;
    while (pendingHead < pending.length) {
      const ip = pending[pendingHead++]!;
      const p = ip.n1;
      const x = ip.n2;
      pending2.clear(x * statesLen + p);
      // find states that need to be split off their blocks
      for (let m = active[p]![x]!.first; m !== null; m = m.next) {
        const r = reverse[m.q]![x];
        if (r !== undefined) {
          for (const i of r) {
            if (!split.get(i)) {
              split.set(i);
              const j = block[i]!;
              splitblock[j]!.push(i);
              if (!refine2.get(j)) {
                refine2.set(j);
                refine.set(j);
              }
            }
          }
        }
      }

      // refine blocks
      for (let j = refine.nextSetBit(0); j >= 0; j = refine.nextSetBit(j + 1)) {
        const sb = splitblock[j]!;
        if (sb.length < partition[j]!.size()) {
          const b1 = partition[j]!;
          const b2 = partition[k]!;
          for (const s of sb) {
            b1.remove(s);
            b2.add(s);
            block[s] = k;
            for (let c = 0; c < sigmaLen; c++) {
              const sn = active2[s]![c];
              if (sn !== null && sn !== undefined && sn.sl === active[j]![c]) {
                sn.remove();
                active2[s]![c] = active[k]![c]!.add(s);
              }
            }
          }
          // update pending
          for (let c = 0; c < sigmaLen; c++) {
            const aj = active[j]![c]!.size;
            const ak = active[k]![c]!.size;
            const ofs = c * statesLen;
            if (!pending2.get(ofs + j) && 0 < aj && aj <= ak) {
              pending2.set(ofs + j);
              pending.push(new IntPair(j, c));
            } else {
              pending2.set(ofs + k);
              pending.push(new IntPair(k, c));
            }
          }
          k++;
        }
        refine2.clear(j);
        for (const s of sb) {
          split.clear(s);
        }
        sb.length = 0;
      }
      refine.clear0();
    }

    const result = new Automaton();
    const t = new Transition();

    // make a new state for each equivalence class, set initial state
    const stateMap = new Int32Array(statesLen);
    const stateRep = new Int32Array(k);

    result.createState();

    // NOTE: not assigning initial state here; it's always state 0
    for (let n = 0; n < k; n++) {
      let isInitial = false;
      for (const q of partition[n]!.toArray()) {
        if (q === 0) {
          isInitial = true;
          break;
        }
      }

      let newState: number;
      if (isInitial) {
        newState = 0;
      } else {
        newState = result.createState();
      }

      for (const q of partition[n]!.toArray()) {
        stateMap[q] = newState;
        // System.out.println("  q=" + q + " -> " + newState);
        result.setAccept(newState, a.isAccept(q));
        stateRep[newState] = q; // select representative
      }
    }

    // build transitions and set acceptance
    for (let n = 0; n < k; n++) {
      const numTransitions = a.initTransition(stateRep[n]!, t);
      for (let i = 0; i < numTransitions; i++) {
        a.getNextTransition(t);
        // System.out.println("  add trans");
        result.addTransition(n, stateMap[t.dest]!, t.min, t.max);
      }
    }
    result.finishState();
    // System.out.println(result.getNumStates() + " states");

    return Operations.removeDeadStates(result);
  },
};
