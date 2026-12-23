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

// Port of org.apache.lucene.util.automaton.Automaton (Lucene 5.2.1).

import { IllegalArgumentException, IllegalStateException } from "../../errors.js";
import type { Accountable } from "../Accountable.js";
import { ArrayUtil } from "../ArrayUtil.js";
import { lassert } from "../assertions.js";
import { InPlaceMergeSorter } from "../InPlaceMergeSorter.js";
import { JavaBitSet } from "../JavaBitSet.js";
import { RamUsageEstimator } from "../RamUsageEstimator.js";
import { Sorter } from "../Sorter.js";
import { Transition } from "./Transition.js";

const MAX_CODE_POINT = 0x10ffff;
const MIN_CODE_POINT = 0;

/**
 * Represents an automaton and all its states and transitions. States are integers and must be created using {@link #createState}. Mark a state as an accept state using {@link #setAccept}. Add transitions using {@link #addTransition}. Each state must have all of its transitions added at once; if this is too restrictive then use {@link Automaton.Builder} instead. State 0 is always the initial state. Once a state is finished, either because you've starting adding transitions to another state or you call {@link #finishState}, then that states transitions are sorted (first by min, then max, then dest) and reduced (transitions with adjacent labels going to the same dest are combined).
 */
export class Automaton implements Accountable {
  /** Where we next write to the int[] states; this increments by 2 for each added state because we pack a pointer to the transitions array and a count of how many transitions leave the state. */
  private nextState = 0;

  /** Where we next write to in int[] transitions; this increments by 3 for each added transition because we pack min, max, dest in sequence. */
  private nextTransition = 0;

  /** Current state we are adding transitions to; the caller must add all transitions for this state before moving onto another state. */
  private curState = -1;

  /** Index in the transitions array, where this states leaving transitions are stored, or -1 if this state has not added any transitions yet, followed by number of transitions. */
  private states: Int32Array;

  private readonly isAccept_: JavaBitSet;

  /** Holds toState, min, max for each transition. */
  private transitions: Int32Array;

  /** True if no state has two transitions leaving with the same label. */
  private deterministic_ = true;

  /** Sole constructor; creates an automaton with no states. */
  constructor(numStates = 2, numTransitions = 2) {
    this.states = new Int32Array(numStates * 2);
    this.isAccept_ = new JavaBitSet(numStates);
    this.transitions = new Int32Array(numTransitions * 3);
  }

  /** Create a new state. */
  createState(): number {
    this.growStates();
    const state = this.nextState / 2;
    this.states[this.nextState] = -1;
    this.nextState += 2;
    return state;
  }

  /** Set or clear this state as an accept state. */
  setAccept(state: number, accept: boolean): void {
    if (state >= this.getNumStates()) {
      throw new IllegalArgumentException("state=" + state + " is out of bounds (numStates=" + this.getNumStates() + ")");
    }

    if (accept) {
      this.isAccept_.set(state);
    } else {
      this.isAccept_.clear(state);
    }
  }

  /** Sugar to get all transitions for all states. This is object-heavy; it's better to iterate state by state instead. */
  getSortedTransitions(): Transition[][] {
    const numStates = this.getNumStates();
    const transitions: Transition[][] = new Array<Transition[]>(numStates);
    for (let s = 0; s < numStates; s++) {
      const numTransitions = this.getNumTransitions(s);
      transitions[s] = new Array<Transition>(numTransitions);
      for (let t = 0; t < numTransitions; t++) {
        const transition = new Transition();
        this.getTransition(s, t, transition);
        transitions[s]![t] = transition;
      }
    }

    return transitions;
  }

  /** Returns accept states. If the bit is set then that state is an accept state. */
  getAcceptStates(): JavaBitSet {
    return this.isAccept_;
  }

  /** Returns true if this state is an accept state. */
  isAccept(state: number): boolean {
    return this.isAccept_.get(state);
  }

  /** Add a new transition with min = max = label. */
  addTransition(source: number, dest: number, label: number): void;
  /** Add a new transition with the specified source, dest, min, max. */
  addTransition(source: number, dest: number, min: number, max: number): void;
  addTransition(source: number, dest: number, min: number, max?: number): void {
    if (max === undefined) max = min;
    lassert(() => this.nextTransition % 3 === 0);

    if (source >= this.nextState / 2) {
      throw new IllegalArgumentException("source=" + source + " is out of bounds (maxState is " + (this.nextState / 2 - 1) + ")");
    }
    if (dest >= this.nextState / 2) {
      throw new IllegalArgumentException("dest=" + dest + " is out of bounds (max state is " + (this.nextState / 2 - 1) + ")");
    }

    this.growTransitions();
    if (this.curState !== source) {
      if (this.curState !== -1) {
        this.finishCurrentState();
      }

      // Move to next source:
      this.curState = source;
      if (this.states[2 * this.curState] !== -1) {
        throw new IllegalStateException("from state (" + source + ") already had transitions added");
      }
      lassert(() => this.states[2 * this.curState + 1] === 0);
      this.states[2 * this.curState] = this.nextTransition;
    }

    this.transitions[this.nextTransition++] = dest;
    this.transitions[this.nextTransition++] = min;
    this.transitions[this.nextTransition++] = max;

    // Increment transition count for this state
    this.states[2 * this.curState + 1]!++;
  }

  /** Add a [virtual] epsilon transition between source and dest. Dest state must already have all transitions added because this method simply copies those same transitions over to source. */
  addEpsilon(source: number, dest: number): void {
    const t = new Transition();
    const count = this.initTransition(dest, t);
    for (let i = 0; i < count; i++) {
      this.getNextTransition(t);
      this.addTransition(source, t.dest, t.min, t.max);
    }
    if (this.isAccept(dest)) {
      this.setAccept(source, true);
    }
  }

  /** Copies over all states/transitions from other. The states numbers are sequentially assigned (appended). */
  copy(other: Automaton): void {
    // Bulk copy and then fixup the state pointers:
    const stateOffset = this.getNumStates();
    this.states = ArrayUtil.grow(this.states, this.nextState + other.nextState);
    this.states.set(other.states.subarray(0, other.nextState), this.nextState);
    for (let i = 0; i < other.nextState; i += 2) {
      if (this.states[this.nextState + i] !== -1) {
        this.states[this.nextState + i] = this.states[this.nextState + i]! + this.nextTransition;
      }
    }
    this.nextState += other.nextState;
    const otherNumStates = other.getNumStates();
    const otherAcceptStates = other.getAcceptStates();
    let state = 0;
    while (state < otherNumStates && (state = otherAcceptStates.nextSetBit(state)) !== -1) {
      this.setAccept(stateOffset + state, true);
      state++;
    }

    // Bulk copy and then fixup dest for each transition:
    this.transitions = ArrayUtil.grow(this.transitions, this.nextTransition + other.nextTransition);
    this.transitions.set(other.transitions.subarray(0, other.nextTransition), this.nextTransition);
    for (let i = 0; i < other.nextTransition; i += 3) {
      this.transitions[this.nextTransition + i] = this.transitions[this.nextTransition + i]! + stateOffset;
    }
    this.nextTransition += other.nextTransition;

    if (other.deterministic_ === false) {
      this.deterministic_ = false;
    }
  }

  /** Freezes the last state, sorting and reducing the transitions. */
  private finishCurrentState(): void {
    const numTransitions = this.states[2 * this.curState + 1]!;
    lassert(() => numTransitions > 0);

    const offset = this.states[2 * this.curState]!;
    const start = offset / 3;
    this.destMinMaxSorter.sort(start, start + numTransitions);

    // Reduce any "adjacent" transitions:
    let upto = 0;
    let min = -1;
    let max = -1;
    let dest = -1;

    for (let i = 0; i < numTransitions; i++) {
      const tDest = this.transitions[offset + 3 * i]!;
      const tMin = this.transitions[offset + 3 * i + 1]!;
      const tMax = this.transitions[offset + 3 * i + 2]!;

      if (dest === tDest) {
        if (tMin <= max + 1) {
          if (tMax > max) {
            max = tMax;
          }
        } else {
          if (dest !== -1) {
            this.transitions[offset + 3 * upto] = dest;
            this.transitions[offset + 3 * upto + 1] = min;
            this.transitions[offset + 3 * upto + 2] = max;
            upto++;
          }
          min = tMin;
          max = tMax;
        }
      } else {
        if (dest !== -1) {
          this.transitions[offset + 3 * upto] = dest;
          this.transitions[offset + 3 * upto + 1] = min;
          this.transitions[offset + 3 * upto + 2] = max;
          upto++;
        }
        dest = tDest;
        min = tMin;
        max = tMax;
      }
    }

    if (dest !== -1) {
      // Last transition
      this.transitions[offset + 3 * upto] = dest;
      this.transitions[offset + 3 * upto + 1] = min;
      this.transitions[offset + 3 * upto + 2] = max;
      upto++;
    }

    this.nextTransition -= (numTransitions - upto) * 3;
    this.states[2 * this.curState + 1] = upto;

    // Sort transitions by min/max/dest:
    this.minMaxDestSorter.sort(start, start + upto);

    if (this.deterministic_ && upto > 1) {
      let lastMax = this.transitions[offset + 2]!;
      for (let i = 1; i < upto; i++) {
        min = this.transitions[offset + 3 * i + 1]!;
        if (min <= lastMax) {
          this.deterministic_ = false;
          break;
        }
        lastMax = this.transitions[offset + 3 * i + 2]!;
      }
    }
  }

  /** Returns true if this automaton is deterministic (for ever state there is only one transition for each label). */
  isDeterministic(): boolean {
    return this.deterministic_;
  }

  /** Finishes the current state; call this once you are done adding transitions for a state. This is automatically called if you start adding transitions to a new source state, but for the last state you add you need to this method yourself. */
  finishState(): void {
    if (this.curState !== -1) {
      this.finishCurrentState();
      this.curState = -1;
    }
  }

  /** How many states this automaton has. */
  getNumStates(): number {
    return this.nextState / 2;
  }

  /** How many transitions this automaton has. */
  getNumTransitionsTotal(): number {
    return this.nextTransition / 3;
  }

  /** How many transitions this state has. (getNumTransitions(state) in Java; the no-arg total is {@link getNumTransitionsTotal}.) */
  getNumTransitions(state?: number): number {
    if (state === undefined) {
      return this.nextTransition / 3;
    }
    lassert(() => state >= 0);
    const count = this.states[2 * state + 1]!;
    if (count === -1) {
      return 0;
    } else {
      return count;
    }
  }

  private growStates(): void {
    if (this.nextState + 2 >= this.states.length) {
      this.states = ArrayUtil.grow(this.states, this.nextState + 2);
    }
  }

  private growTransitions(): void {
    if (this.nextTransition + 3 >= this.transitions.length) {
      this.transitions = ArrayUtil.grow(this.transitions, this.nextTransition + 3);
    }
  }

  /** Sorts transitions array in-place. */
  private readonly destMinMaxSorter: Sorter = (() => {
    const self = this;
    return new (class extends InPlaceMergeSorter {
      private swapOne(i: number, j: number): void {
        const t = self.transitions;
        const x = t[i]!;
        t[i] = t[j]!;
        t[j] = x;
      }

      protected swap(i: number, j: number): void {
        const iStart = 3 * i;
        const jStart = 3 * j;
        this.swapOne(iStart, jStart);
        this.swapOne(iStart + 1, jStart + 1);
        this.swapOne(iStart + 2, jStart + 2);
      }

      protected compare(i: number, j: number): number {
        const t = self.transitions;
        const iStart = 3 * i;
        const jStart = 3 * j;

        // First dest:
        const iDest = t[iStart]!;
        const jDest = t[jStart]!;
        if (iDest < jDest) {
          return -1;
        } else if (iDest > jDest) {
          return 1;
        }

        // Then min:
        const iMin = t[iStart + 1]!;
        const jMin = t[jStart + 1]!;
        if (iMin < jMin) {
          return -1;
        } else if (iMin > jMin) {
          return 1;
        }

        // Then max:
        const iMax = t[iStart + 2]!;
        const jMax = t[jStart + 2]!;
        if (iMax < jMax) {
          return -1;
        } else if (iMax > jMax) {
          return 1;
        }

        return 0;
      }
    })();
  })();

  /** Sorts transitions array in-place. */
  private readonly minMaxDestSorter: Sorter = (() => {
    const self = this;
    return new (class extends InPlaceMergeSorter {
      private swapOne(i: number, j: number): void {
        const t = self.transitions;
        const x = t[i]!;
        t[i] = t[j]!;
        t[j] = x;
      }

      protected swap(i: number, j: number): void {
        const iStart = 3 * i;
        const jStart = 3 * j;
        this.swapOne(iStart, jStart);
        this.swapOne(iStart + 1, jStart + 1);
        this.swapOne(iStart + 2, jStart + 2);
      }

      protected compare(i: number, j: number): number {
        const t = self.transitions;
        const iStart = 3 * i;
        const jStart = 3 * j;

        // First min:
        const iMin = t[iStart + 1]!;
        const jMin = t[jStart + 1]!;
        if (iMin < jMin) {
          return -1;
        } else if (iMin > jMin) {
          return 1;
        }

        // Then max:
        const iMax = t[iStart + 2]!;
        const jMax = t[jStart + 2]!;
        if (iMax < jMax) {
          return -1;
        } else if (iMax > jMax) {
          return 1;
        }

        // Then dest:
        const iDest = t[iStart]!;
        const jDest = t[jStart]!;
        if (iDest < jDest) {
          return -1;
        } else if (iDest > jDest) {
          return 1;
        }

        return 0;
      }
    })();
  })();

  /** Initialize the provided Transition to iterate through all transitions leaving the specified state. You must call {@link #getNextTransition} to get each transition. Returns the number of transitions leaving this state. */
  initTransition(state: number, t: Transition): number {
    lassert(() => state < this.nextState / 2, () => "state=" + state + " nextState=" + this.nextState);
    t.source = state;
    t.transitionUpto = this.states[2 * state]!;
    return this.getNumTransitions(state);
  }

  /** Iterate to the next transition after the provided one */
  getNextTransition(t: Transition): void {
    // Make sure there is still a transition left:
    lassert(() => t.transitionUpto + 3 - this.states[2 * t.source]! <= 3 * this.states[2 * t.source + 1]!);

    // Make sure transitions are in fact sorted:
    lassert(() => this.transitionSorted(t));

    t.dest = this.transitions[t.transitionUpto++]!;
    t.min = this.transitions[t.transitionUpto++]!;
    t.max = this.transitions[t.transitionUpto++]!;
  }

  private transitionSorted(t: Transition): boolean {
    const upto = t.transitionUpto;
    if (upto === this.states[2 * t.source]) {
      // Transition isn't initialized yet (this is the first transition); don't check:
      return true;
    }

    const nextDest = this.transitions[upto]!;
    const nextMin = this.transitions[upto + 1]!;
    const nextMax = this.transitions[upto + 2]!;
    if (nextMin > t.min) {
      return true;
    } else if (nextMin < t.min) {
      return false;
    }

    // Min is equal, now test max:
    if (nextMax > t.max) {
      return true;
    } else if (nextMax < t.max) {
      return false;
    }

    // Max is also equal, now test dest:
    if (nextDest > t.dest) {
      return true;
    } else if (nextDest < t.dest) {
      return false;
    }

    // We should never see fully equal transitions here:
    return false;
  }

  /** Fill the provided {@link Transition} with the index'th transition leaving the specified state. */
  getTransition(state: number, index: number, t: Transition): void {
    let i = this.states[2 * state]! + 3 * index;
    t.source = state;
    t.dest = this.transitions[i++]!;
    t.min = this.transitions[i++]!;
    t.max = this.transitions[i++]!;
  }

  /** @internal package-private in Java */
  static appendCharString(c: number, b: { s: string }): void {
    if (c >= 0x21 && c <= 0x7e && c !== 92 && c !== 34) b.s += String.fromCodePoint(c);
    else {
      b.s += "\\\\U";
      const s = c.toString(16);
      if (c < 0x10) b.s += "0000000" + s;
      else if (c < 0x100) b.s += "000000" + s;
      else if (c < 0x1000) b.s += "00000" + s;
      else if (c < 0x10000) b.s += "0000" + s;
      else if (c < 0x100000) b.s += "000" + s;
      else if (c < 0x1000000) b.s += "00" + s;
      else if (c < 0x10000000) b.s += "0" + s;
      else b.s += s;
    }
  }

  /** Returns the dot (graphviz) representation of this automaton. This is extremely useful for visualizing the automaton. */
  toDot(): string {
    const b = { s: "" };
    b.s += "digraph Automaton {\n";
    b.s += "  rankdir = LR\n";
    const numStates = this.getNumStates();
    if (numStates > 0) {
      b.s += '  initial [shape=plaintext,label="0"]\n';
      b.s += "  initial -> 0\n";
    }

    const t = new Transition();

    for (let state = 0; state < numStates; state++) {
      b.s += "  ";
      b.s += state;
      if (this.isAccept(state)) {
        b.s += ' [shape=doublecircle,label="' + state + '"]\n';
      } else {
        b.s += ' [shape=circle,label="' + state + '"]\n';
      }
      const numTransitions = this.initTransition(state, t);
      for (let i = 0; i < numTransitions; i++) {
        this.getNextTransition(t);
        lassert(() => t.max >= t.min);
        b.s += "  ";
        b.s += state;
        b.s += " -> ";
        b.s += t.dest;
        b.s += ' [label="';
        Automaton.appendCharString(t.min, b);
        if (t.max !== t.min) {
          b.s += "-";
          Automaton.appendCharString(t.max, b);
        }
        b.s += '"]\n';
      }
    }
    b.s += "}";
    return b.s;
  }

  /** Returns sorted array of all interval start points. */
  getStartPoints(): Int32Array {
    const pointset = new Set<number>();
    pointset.add(MIN_CODE_POINT);
    for (let s = 0; s < this.nextState; s += 2) {
      let trans = this.states[s]!;
      const limit = trans + 3 * this.states[s + 1]!;
      while (trans < limit) {
        const min = this.transitions[trans + 1]!;
        const max = this.transitions[trans + 2]!;
        pointset.add(min);
        if (max < MAX_CODE_POINT) {
          pointset.add(max + 1);
        }
        trans += 3;
      }
    }
    const points = Int32Array.from(pointset);
    points.sort();
    return points;
  }

  /** Performs lookup in transitions, assuming determinism. */
  step(state: number, label: number): number {
    lassert(() => state >= 0);
    lassert(() => label >= 0);
    let trans = this.states[2 * state]!;
    const limit = trans + 3 * this.states[2 * state + 1]!;
    // TODO: we could do binary search here
    while (trans < limit) {
      const dest = this.transitions[trans]!;
      const min = this.transitions[trans + 1]!;
      const max = this.transitions[trans + 2]!;
      if (min <= label && label <= max) {
        return dest;
      }
      trans += 3;
    }

    return -1;
  }

  ramBytesUsed(): number {
    // TODO: BitSet RAM usage (isAccept.size()/8) isn't fully accurate...
    return (
      RamUsageEstimator.NUM_BYTES_OBJECT_HEADER +
      RamUsageEstimator.sizeOf(this.states) +
      RamUsageEstimator.sizeOf(this.transitions) +
      RamUsageEstimator.NUM_BYTES_OBJECT_HEADER +
      this.isAccept_.size() / 8 +
      RamUsageEstimator.NUM_BYTES_OBJECT_REF +
      2 * RamUsageEstimator.NUM_BYTES_OBJECT_REF +
      3 * RamUsageEstimator.NUM_BYTES_INT +
      RamUsageEstimator.NUM_BYTES_BOOLEAN
    );
  }

  getChildResources(): readonly Accountable[] {
    return [];
  }

  /** Records new states and transitions (see {@link AutomatonBuilder}). */
  static Builder: typeof AutomatonBuilder;
}

/** Records new states and transitions and then {@link #finish} creates the {@link Automaton}. Use this when you cannot create the Automaton directly because it's too restrictive to have to add all transitions leaving each state at once. */
export class AutomatonBuilder {
  private nextState = 0;
  private readonly isAccept_: JavaBitSet;
  private transitions: Int32Array;
  private nextTransition = 0;

  /** Default constructor, pre-allocating for 16 states and transitions. */
  constructor(numStates = 16, numTransitions = 16) {
    this.isAccept_ = new JavaBitSet(numStates);
    this.transitions = new Int32Array(numTransitions * 4);
  }

  addTransition(source: number, dest: number, label: number): void;
  addTransition(source: number, dest: number, min: number, max: number): void;
  addTransition(source: number, dest: number, min: number, max?: number): void {
    if (max === undefined) max = min;
    if (this.transitions.length < this.nextTransition + 4) {
      this.transitions = ArrayUtil.grow(this.transitions, this.nextTransition + 4);
    }
    this.transitions[this.nextTransition++] = source;
    this.transitions[this.nextTransition++] = dest;
    this.transitions[this.nextTransition++] = min;
    this.transitions[this.nextTransition++] = max;
  }

  /** Add a [virtual] epsilon transition between source and dest. Dest state must already have all transitions added because this method simply copies those same transitions over to source. */
  addEpsilon(source: number, dest: number): void {
    for (let upto = 0; upto < this.nextTransition; upto += 4) {
      if (this.transitions[upto] === dest) {
        this.addTransition(source, this.transitions[upto + 1]!, this.transitions[upto + 2]!, this.transitions[upto + 3]!);
      }
    }
    if (this.isAccept(dest)) {
      this.setAccept(source, true);
    }
  }

  private readonly sorter: Sorter = (() => {
    const self = this;
    return new (class extends InPlaceMergeSorter {
      private swapOne(i: number, j: number): void {
        const t = self.transitions;
        const x = t[i]!;
        t[i] = t[j]!;
        t[j] = x;
      }

      protected swap(i: number, j: number): void {
        const iStart = 4 * i;
        const jStart = 4 * j;
        this.swapOne(iStart, jStart);
        this.swapOne(iStart + 1, jStart + 1);
        this.swapOne(iStart + 2, jStart + 2);
        this.swapOne(iStart + 3, jStart + 3);
      }

      protected compare(i: number, j: number): number {
        const t = self.transitions;
        const iStart = 4 * i;
        const jStart = 4 * j;

        // First src:
        const iSrc = t[iStart]!;
        const jSrc = t[jStart]!;
        if (iSrc < jSrc) {
          return -1;
        } else if (iSrc > jSrc) {
          return 1;
        }

        // Then min:
        const iMin = t[iStart + 2]!;
        const jMin = t[jStart + 2]!;
        if (iMin < jMin) {
          return -1;
        } else if (iMin > jMin) {
          return 1;
        }

        // Then max:
        const iMax = t[iStart + 3]!;
        const jMax = t[jStart + 3]!;
        if (iMax < jMax) {
          return -1;
        } else if (iMax > jMax) {
          return 1;
        }

        // First dest:
        const iDest = t[iStart + 1]!;
        const jDest = t[jStart + 1]!;
        if (iDest < jDest) {
          return -1;
        } else if (iDest > jDest) {
          return 1;
        }

        return 0;
      }
    })();
  })();

  /** Compiles all added states and transitions into a new {@code Automaton} and returns it. */
  finish(): Automaton {
    // Create automaton with the correct size.
    const numStates = this.nextState;
    const numTransitions = this.nextTransition / 4;
    const a = new Automaton(numStates, numTransitions);

    // Create all states.
    for (let state = 0; state < numStates; state++) {
      a.createState();
      a.setAccept(state, this.isAccept(state));
    }

    // Create all transitions
    this.sorter.sort(0, numTransitions);
    for (let upto = 0; upto < this.nextTransition; upto += 4) {
      a.addTransition(this.transitions[upto]!, this.transitions[upto + 1]!, this.transitions[upto + 2]!, this.transitions[upto + 3]!);
    }

    a.finishState();
    return a;
  }

  /** Create a new state. */
  createState(): number {
    return this.nextState++;
  }

  /** Set or clear this state as an accept state. */
  setAccept(state: number, accept: boolean): void {
    if (state >= this.getNumStates()) {
      throw new IllegalArgumentException("state=" + state + " is out of bounds (numStates=" + this.getNumStates() + ")");
    }

    this.isAccept_.set(state, accept);
  }

  /** Returns true if this state is an accept state. */
  isAccept(state: number): boolean {
    return this.isAccept_.get(state);
  }

  /** How many states this automaton has. */
  getNumStates(): number {
    return this.nextState;
  }

  /** Copies over all states/transitions from other. */
  copy(other: Automaton): void {
    const offset = this.getNumStates();
    const otherNumStates = other.getNumStates();

    this.copyStates(other);

    // Copy all transitions
    const t = new Transition();
    for (let s = 0; s < otherNumStates; s++) {
      const count = other.initTransition(s, t);
      for (let i = 0; i < count; i++) {
        other.getNextTransition(t);
        this.addTransition(offset + s, offset + t.dest, t.min, t.max);
      }
    }
  }

  /** Copies over all states from other but not the transitions. */
  copyStates(other: Automaton): void {
    const otherNumStates = other.getNumStates();
    for (let s = 0; s < otherNumStates; s++) {
      const newState = this.createState();
      this.setAccept(newState, other.isAccept(s));
    }
  }
}

Automaton.Builder = AutomatonBuilder;
