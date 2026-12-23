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

// Port of org.apache.lucene.util.automaton.Operations (Lucene 5.2.1).
// Deviations: java.util.LinkedList work lists are arrays with a head index; HashMaps keyed by StatePair / SortedIntSet use
// string keys (value equality); HashSet<Integer> iteration (toSet) order is irrelevant to the resulting automaton
// because the builder sorts transitions; getFiniteStrings returns an array (Java: unordered HashSet).

import { IllegalArgumentException } from "../../errors.js";
import { ArrayUtil } from "../ArrayUtil.js";
import { lassert } from "../assertions.js";
import { BytesRef } from "../BytesRef.js";
import { BytesRefBuilder } from "../BytesRefBuilder.js";
import { IntsRef } from "../IntsRef.js";
import { IntsRefBuilder } from "../IntsRefBuilder.js";
import { JavaBitSet } from "../JavaBitSet.js";
import { RamUsageEstimator } from "../RamUsageEstimator.js";
import { Automata } from "./Automata.js";
import { Automaton, AutomatonBuilder } from "./Automaton.js";
import { FrozenIntSet, SortedIntSet } from "./SortedIntSet.js";
import { StatePair } from "./StatePair.js";
import { TooComplexToDeterminizeException } from "./TooComplexToDeterminizeException.js";
import { Transition } from "./Transition.js";

const MIN_CODE_POINT = 0;
const MAX_CODE_POINT = 0x10ffff;

/** work list with removeFirst() */
class Work<T> {
  private readonly items: T[] = [];
  private head = 0;

  add(x: T): void {
    this.items.push(x);
  }

  size(): number {
    return this.items.length - this.head;
  }

  isEmpty(): boolean {
    return this.size() === 0;
  }

  removeFirst(): T {
    return this.items[this.head++]!;
  }
}

/** Holds one transition (dest, min, max) packed in an int[]. */
class TransitionList {
  transitions = new Int32Array(3);
  next = 0;

  add(t: Transition): void {
    if (this.transitions.length < this.next + 3) {
      this.transitions = ArrayUtil.grow(this.transitions, this.next + 3);
    }
    this.transitions[this.next] = t.dest;
    this.transitions[this.next + 1] = t.min;
    this.transitions[this.next + 2] = t.max;
    this.next += 3;
  }
}

/** Holds all transitions that start or end at a specific point. */
class PointTransitions {
  point = 0;
  readonly ends = new TransitionList();
  readonly starts = new TransitionList();

  reset(point: number): void {
    this.point = point;
    this.ends.next = 0;
    this.starts.next = 0;
  }
}

class PointTransitionSet {
  count = 0;
  points: Array<PointTransitions | undefined> = new Array<PointTransitions | undefined>(5);

  private static readonly HASHMAP_CUTOVER = 30;
  private readonly map = new Map<number, PointTransitions>();
  private useHash = false;

  private next(point: number): PointTransitions {
    // 1st time we are seeing this point
    if (this.count === this.points.length) {
      const newArray = new Array<PointTransitions | undefined>(ArrayUtil.oversize(1 + this.count, RamUsageEstimator.NUM_BYTES_OBJECT_REF));
      for (let i = 0; i < this.count; i++) newArray[i] = this.points[i];
      this.points = newArray;
    }
    let points0 = this.points[this.count];
    if (points0 === undefined) {
      points0 = this.points[this.count] = new PointTransitions();
    }
    points0.reset(point);
    this.count++;
    return points0;
  }

  private find(point: number): PointTransitions {
    if (this.useHash) {
      let p = this.map.get(point);
      if (p === undefined) {
        p = this.next(point);
        this.map.set(point, p);
      }
      return p;
    } else {
      for (let i = 0; i < this.count; i++) {
        if (this.points[i]!.point === point) {
          return this.points[i]!;
        }
      }

      const p = this.next(point);
      if (this.count === PointTransitionSet.HASHMAP_CUTOVER) {
        // switch to HashMap on the fly
        lassert(() => this.map.size === 0);
        for (let i = 0; i < this.count; i++) {
          this.map.set(this.points[i]!.point, this.points[i]!);
        }
        this.useHash = true;
      }
      return p;
    }
  }

  reset(): void {
    if (this.useHash) {
      this.map.clear();
      this.useHash = false;
    }
    this.count = 0;
  }

  sort(): void {
    // Tim sort performs well on already sorted arrays:
    if (this.count > 1) {
      const sorted = (this.points.slice(0, this.count) as PointTransitions[]).sort((a, b) => a.point - b.point);
      for (let i = 0; i < this.count; i++) this.points[i] = sorted[i];
    }
  }

  add(t: Transition): void {
    this.find(t.min).starts.add(t);
    this.find(1 + t.max).ends.add(t);
  }

  toString(): string {
    let s = "";
    for (let i = 0; i < this.count; i++) {
      if (i > 0) {
        s += " ";
      }
      s += this.points[i]!.point + ":" + this.points[i]!.starts.next / 3 + "," + this.points[i]!.ends.next / 3;
    }
    return s;
  }
}

class PathNode {
  /** Which state the path node ends on, whose transitions we are enumerating. */
  state = 0;

  /** Which state the current transition leads to. */
  to = 0;

  /** Which transition we are on. */
  transition = 0;

  /** Which label we are on, in the min-max range of the current Transition */
  label = 0;

  private readonly t = new Transition();

  resetState(a: Automaton, state: number): void {
    lassert(() => a.getNumTransitions(state) !== 0);
    this.state = state;
    this.transition = 0;
    a.getTransition(state, 0, this.t);
    this.label = this.t.min;
    this.to = this.t.dest;
  }

  /** Returns next label of current transition, or advances to next transition and returns its first label, if current one is exhausted. If there are no more transitions, returns -1. */
  nextLabel(a: Automaton): number {
    if (this.label > this.t.max) {
      // We've exhaused the current transition's labels; move to next transitions:
      this.transition++;
      if (this.transition >= a.getNumTransitions(this.state)) {
        // We're done iterating transitions leaving this state
        return -1;
      }
      a.getTransition(this.state, this.transition, this.t);
      this.label = this.t.min;
      this.to = this.t.dest;
    }
    return this.label++;
  }
}

function getNode(nodes: Array<PathNode | undefined>, index: number): PathNode {
  lassert(() => index < nodes.length);
  if (nodes[index] === undefined) {
    nodes[index] = new PathNode();
  }
  return nodes[index]!;
}

function toSet(a: Automaton, offset: number): number[] {
  const numStates = a.getNumStates();
  const isAccept = a.getAcceptStates();
  const result: number[] = [];
  let upto = 0;
  while (upto < numStates && (upto = isAccept.nextSetBit(upto)) !== -1) {
    result.push(offset + upto);
    upto++;
  }

  return result;
}

function getLiveStatesFromInitial(a: Automaton): JavaBitSet {
  const numStates = a.getNumStates();
  const live = new JavaBitSet(numStates);
  if (numStates === 0) {
    return live;
  }
  const workList = new Work<number>();
  live.set(0);
  workList.add(0);

  const t = new Transition();
  while (workList.isEmpty() === false) {
    const s = workList.removeFirst();
    const count = a.initTransition(s, t);
    for (let i = 0; i < count; i++) {
      a.getNextTransition(t);
      if (live.get(t.dest) === false) {
        live.set(t.dest);
        workList.add(t.dest);
      }
    }
  }

  return live;
}

/** Returns the set of live states (those that can reach an accept state). */
function getLiveStatesToAccept(a: Automaton): JavaBitSet {
  const builder = new AutomatonBuilder();

  // NOTE: not great that we require a bunch of heap when computing emptiness, but REALLY we are doing a sparse set
  // reachability. We do so by transposing the automaton.
  const t = new Transition();
  const numStates = a.getNumStates();
  for (let s = 0; s < numStates; s++) {
    builder.createState();
  }
  for (let s = 0; s < numStates; s++) {
    const count = a.initTransition(s, t);
    for (let i = 0; i < count; i++) {
      a.getNextTransition(t);
      builder.addTransition(t.dest, s, t.min, t.max);
    }
  }
  const a2 = builder.finish();

  const workList = new Work<number>();
  const live = new JavaBitSet(numStates);
  const acceptBits = a.getAcceptStates();
  let s = 0;
  while (s < numStates && (s = acceptBits.nextSetBit(s)) !== -1) {
    live.set(s);
    workList.add(s);
    s++;
  }

  while (workList.isEmpty() === false) {
    s = workList.removeFirst();
    const count = a2.initTransition(s, t);
    for (let i = 0; i < count; i++) {
      a2.getNextTransition(t);
      if (live.get(t.dest) === false) {
        live.set(t.dest);
        workList.add(t.dest);
      }
    }
  }

  return live;
}

/** Returns the set of live states (reachable from initial and able to reach an accept state). */
function getLiveStates(a: Automaton): JavaBitSet {
  const live = getLiveStatesFromInitial(a);
  live.and(getLiveStatesToAccept(a));
  return live;
}

function isFiniteRec(scratch: Transition, a: Automaton, state: number, path: JavaBitSet, visited: JavaBitSet): boolean {
  path.set(state);
  const numTransitions = a.initTransition(state, scratch);
  for (let t = 0; t < numTransitions; t++) {
    a.getTransition(state, t, scratch);
    if (path.get(scratch.dest) || (!visited.get(scratch.dest) && !isFiniteRec(scratch, a, scratch.dest, path, visited))) {
      return false;
    }
  }
  path.clear(state);
  visited.set(state);
  return true;
}

function reverseBytes(ref: BytesRef): void {
  if (ref.length <= 1) return;
  const num = ref.length >> 1;
  for (let i = ref.offset; i < ref.offset + num; i++) {
    const b = ref.bytes[i]!;
    ref.bytes[i] = ref.bytes[ref.offset * 2 + ref.length - i - 1]!;
    ref.bytes[ref.offset * 2 + ref.length - i - 1] = b;
  }
}

/** Automata operations. */
export const Operations = {
  /** Default maximum number of states that {@link Operations#determinize} should create. */
  DEFAULT_MAX_DETERMINIZED_STATES: 10000,

  /** Returns an automaton that accepts the concatenation of the languages of the given automata. */
  concatenate(a1: Automaton | readonly Automaton[], a2?: Automaton): Automaton {
    const l: readonly Automaton[] = a2 !== undefined ? [a1 as Automaton, a2] : (a1 as readonly Automaton[]);
    const result = new Automaton();

    // First pass: create all states
    for (const a of l) {
      if (a.getNumStates() === 0) {
        result.finishState();
        return result;
      }
      const numStates = a.getNumStates();
      for (let s = 0; s < numStates; s++) {
        result.createState();
      }
    }

    // Second pass: add transitions, carefully handling the base/accept transitions
    let stateOffset = 0;
    const t = new Transition();
    for (let i = 0; i < l.length; i++) {
      const a = l[i]!;
      const numStates = a.getNumStates();

      const nextA = i === l.length - 1 ? null : l[i + 1]!;

      for (let s = 0; s < numStates; s++) {
        let numTransitions = a.initTransition(s, t);
        for (let j = 0; j < numTransitions; j++) {
          a.getNextTransition(t);
          result.addTransition(stateOffset + s, stateOffset + t.dest, t.min, t.max);
        }

        if (a.isAccept(s)) {
          let followA: Automaton | null = nextA;
          let followOffset = stateOffset;
          let upto = i + 1;
          while (true) {
            if (followA !== null) {
              // Adds a "virtual" epsilon transition:
              numTransitions = followA.initTransition(0, t);
              for (let j = 0; j < numTransitions; j++) {
                followA.getNextTransition(t);
                result.addTransition(stateOffset + s, followOffset + numStates + t.dest, t.min, t.max);
              }
              if (followA.isAccept(0)) {
                // Keep chaining if followA accepts empty string
                followOffset += followA.getNumStates();
                followA = upto === l.length - 1 ? null : l[upto + 1]!;
                upto++;
              } else {
                break;
              }
            } else {
              // Final state of the last automaton:
              result.setAccept(stateOffset + s, true);
              break;
            }
          }
        }
      }

      stateOffset += numStates;
    }

    if (result.getNumStates() === 0) {
      result.createState();
    }

    result.finishState();
    return result;
  },

  /** Returns an automaton that accepts the union of the empty string and the language of the given automaton. This may create a dead state. */
  optional(a: Automaton): Automaton {
    const result = new Automaton();
    result.createState();
    result.setAccept(0, true);
    if (a.getNumStates() > 0) {
      result.copy(a);
      result.addEpsilon(0, 1);
    }
    result.finishState();
    return result;
  },

  /** Returns an automaton that accepts the Kleene star (zero or more concatenated repetitions) of the language of the given automaton. Never modifies the input automaton language. */
  repeat(a: Automaton, min?: number, max?: number): Automaton {
    if (min === undefined) {
      if (a.getNumStates() === 0) {
        // Repeating the empty automata will still only accept the empty automata and not the empty string
        return a;
      }
      const builder = new AutomatonBuilder();
      builder.createState();
      builder.setAccept(0, true);
      builder.copy(a);

      const t = new Transition();
      let count = a.initTransition(0, t);
      for (let i = 0; i < count; i++) {
        a.getNextTransition(t);
        builder.addTransition(0, t.dest + 1, t.min, t.max);
      }

      const numStates = a.getNumStates();
      for (let s = 0; s < numStates; s++) {
        if (a.isAccept(s)) {
          count = a.initTransition(0, t);
          for (let i = 0; i < count; i++) {
            a.getNextTransition(t);
            builder.addTransition(s + 1, t.dest + 1, t.min, t.max);
          }
        }
      }

      return builder.finish();
    }
    if (max === undefined) {
      // repeat(a, count)
      let count = min;
      if (count === 0) {
        return Operations.repeat(a);
      }
      const as: Automaton[] = [];
      while (count-- > 0) {
        as.push(a);
      }
      as.push(Operations.repeat(a));
      return Operations.concatenate(as);
    }
    if (min > max) {
      return Automata.makeEmpty();
    }

    let b: Automaton;
    if (min === 0) {
      b = Automata.makeEmptyString();
    } else if (min === 1) {
      b = new Automaton();
      b.copy(a);
    } else {
      const as: Automaton[] = [];
      for (let i = 0; i < min; i++) {
        as.push(a);
      }
      b = Operations.concatenate(as);
    }

    let prevAcceptStates = toSet(b, 0);
    const builder = new AutomatonBuilder();
    builder.copy(b);
    for (let i = min; i < max; i++) {
      const numStates = builder.getNumStates();
      builder.copy(a);
      for (const s of prevAcceptStates) {
        builder.addEpsilon(s, numStates);
      }
      prevAcceptStates = toSet(a, numStates);
    }

    return builder.finish();
  },

  /** Returns a (deterministic) automaton that accepts the complement of the language of the given automaton. */
  complement(a: Automaton, maxDeterminizedStates: number): Automaton {
    a = Operations.totalize(Operations.determinize(a, maxDeterminizedStates));
    const numStates = a.getNumStates();
    for (let p = 0; p < numStates; p++) {
      a.setAccept(p, !a.isAccept(p));
    }
    return Operations.removeDeadStates(a);
  },

  /** Returns a (deterministic) automaton that accepts the intersection of the language of <code>a1</code> and the complement of the language of <code>a2</code>. */
  minus(a1: Automaton, a2: Automaton, maxDeterminizedStates: number): Automaton {
    if (Operations.isEmpty(a1) || a1 === a2) {
      return Automata.makeEmpty();
    }
    if (Operations.isEmpty(a2)) {
      return a1;
    }
    return Operations.intersection(a1, Operations.complement(a2, maxDeterminizedStates));
  },

  /** Returns an automaton that accepts the intersection of the languages of the given automata. Never modifies the input automata languages. */
  intersection(a1: Automaton, a2: Automaton): Automaton {
    if (a1 === a2) {
      return a1;
    }
    if (a1.getNumStates() === 0) {
      return a1;
    }
    if (a2.getNumStates() === 0) {
      return a2;
    }
    const transitions1 = a1.getSortedTransitions();
    const transitions2 = a2.getSortedTransitions();
    const c = new Automaton();
    c.createState();
    const worklist = new Work<StatePair>();
    const newstates = new Map<string, StatePair>();
    let p = new StatePair(0, 0, 0);
    worklist.add(p);
    newstates.set(p.key(), p);
    while (worklist.size() > 0) {
      p = worklist.removeFirst();
      c.setAccept(p.s, a1.isAccept(p.s1) && a2.isAccept(p.s2));
      const t1 = transitions1[p.s1]!;
      const t2 = transitions2[p.s2]!;
      for (let n1 = 0, b2 = 0; n1 < t1.length; n1++) {
        while (b2 < t2.length && t2[b2]!.max < t1[n1]!.min) b2++;
        for (let n2 = b2; n2 < t2.length && t1[n1]!.max >= t2[n2]!.min; n2++)
          if (t2[n2]!.max >= t1[n1]!.min) {
            const q = new StatePair(t1[n1]!.dest, t2[n2]!.dest);
            let r = newstates.get(q.key());
            if (r === undefined) {
              q.s = c.createState();
              worklist.add(q);
              newstates.set(q.key(), q);
              r = q;
            }
            const min = t1[n1]!.min > t2[n2]!.min ? t1[n1]!.min : t2[n2]!.min;
            const max = t1[n1]!.max < t2[n2]!.max ? t1[n1]!.max : t2[n2]!.max;
            c.addTransition(p.s, r.s, min, max);
          }
      }
    }
    c.finishState();

    return Operations.removeDeadStates(c);
  },

  /** Returns true if these two automata accept exactly the same language. This is a costly computation! Both automata must be determinized and have no dead states! */
  sameLanguage(a1: Automaton, a2: Automaton): boolean {
    if (a1 === a2) {
      return true;
    }
    return Operations.subsetOf(a2, a1) && Operations.subsetOf(a1, a2);
  },

  /** Returns true if the given automaton has any accept states. */
  hasDeadStates(a: Automaton): boolean {
    const liveStates = getLiveStates(a);
    const numLive = liveStates.cardinality();
    const numStates = a.getNumStates();
    lassert(() => numLive <= numStates, () => "numLive=" + numLive + " numStates=" + numStates + " " + liveStates);
    return numLive < numStates;
  },

  /** Returns true if there are dead states reachable from an initial state. */
  hasDeadStatesFromInitial(a: Automaton): boolean {
    const reachableFromInitial = getLiveStatesFromInitial(a);
    const reachableFromAccept = getLiveStatesToAccept(a);
    reachableFromInitial.andNot(reachableFromAccept);
    return reachableFromInitial.isEmpty() === false;
  },

  /** Returns true if there are dead states that reach an accept state. */
  hasDeadStatesToAccept(a: Automaton): boolean {
    const reachableFromInitial = getLiveStatesFromInitial(a);
    const reachableFromAccept = getLiveStatesToAccept(a);
    reachableFromAccept.andNot(reachableFromInitial);
    return reachableFromAccept.isEmpty() === false;
  },

  /** Returns true if the language of <code>a1</code> is a subset of the language of <code>a2</code>. Both automata must be determinized and must have no dead states. */
  subsetOf(a1: Automaton, a2: Automaton): boolean {
    if (a1.isDeterministic() === false) {
      throw new IllegalArgumentException("a1 must be deterministic");
    }
    if (a2.isDeterministic() === false) {
      throw new IllegalArgumentException("a2 must be deterministic");
    }
    lassert(() => Operations.hasDeadStatesFromInitial(a1) === false);
    lassert(() => Operations.hasDeadStatesFromInitial(a2) === false);
    if (a1.getNumStates() === 0) {
      // Empty language is alwyas a subset of any other language
      return true;
    } else if (a2.getNumStates() === 0) {
      return Operations.isEmpty(a1);
    }

    // TODO: cutover to iterators instead
    const transitions1 = a1.getSortedTransitions();
    const transitions2 = a2.getSortedTransitions();
    const worklist = new Work<StatePair>();
    const visited = new Set<string>();
    let p = new StatePair(0, 0);
    worklist.add(p);
    visited.add(p.key());
    while (worklist.size() > 0) {
      p = worklist.removeFirst();
      if (a1.isAccept(p.s1) && a2.isAccept(p.s2) === false) {
        return false;
      }
      const t1 = transitions1[p.s1]!;
      const t2 = transitions2[p.s2]!;
      for (let n1 = 0, b2 = 0; n1 < t1.length; n1++) {
        while (b2 < t2.length && t2[b2]!.max < t1[n1]!.min) {
          b2++;
        }
        let min1 = t1[n1]!.min;
        let max1 = t1[n1]!.max;

        for (let n2 = b2; n2 < t2.length && t1[n1]!.max >= t2[n2]!.min; n2++) {
          if (t2[n2]!.min > min1) {
            return false;
          }
          if (t2[n2]!.max < MAX_CODE_POINT) {
            min1 = t2[n2]!.max + 1;
          } else {
            min1 = MAX_CODE_POINT;
            max1 = MIN_CODE_POINT;
          }
          const q = new StatePair(t1[n1]!.dest, t2[n2]!.dest);
          if (!visited.has(q.key())) {
            worklist.add(q);
            visited.add(q.key());
          }
        }
        if (min1 <= max1) {
          return false;
        }
      }
    }
    return true;
  },

  /** Returns an automaton that accepts the union of the languages of the given automata. */
  union(a1: Automaton | readonly Automaton[], a2?: Automaton): Automaton {
    const l: readonly Automaton[] = a2 !== undefined ? [a1 as Automaton, a2] : (a1 as readonly Automaton[]);
    const result = new Automaton();

    // Create initial state:
    result.createState();

    // Copy over all automata
    for (const a of l) {
      result.copy(a);
    }

    // Add epsilon transition from new initial state
    let stateOffset = 1;
    for (const a of l) {
      if (a.getNumStates() === 0) {
        continue;
      }
      result.addEpsilon(0, stateOffset);
      stateOffset += a.getNumStates();
    }

    result.finishState();

    return Operations.removeDeadStates(result);
  },

  /** Determinizes the given automaton. Worst case complexity: exponential in number of states. */
  determinize(a: Automaton, maxDeterminizedStates: number): Automaton {
    if (a.isDeterministic()) {
      // Already determinized
      return a;
    }
    if (a.getNumStates() <= 1) {
      // Already determinized
      return a;
    }

    // subset construction
    const b = new AutomatonBuilder();

    // Same initial values and state will always have 0 as initial state
    const initialset = new FrozenIntSet(0, 0);

    // Create state 0:
    b.createState();

    const worklist = new Work<FrozenIntSet>();
    const newstate = new Map<string, number>();

    worklist.add(initialset);

    b.setAccept(0, a.isAccept(0));
    newstate.set(initialset.key(), 0);

    // like Set<Integer,PointTransitions>
    const points = new PointTransitionSet();

    // like SortedMap<Integer,Integer>
    const statesSet = new SortedIntSet(5);

    const t = new Transition();

    while (worklist.size() > 0) {
      const s = worklist.removeFirst();

      // Collate all outgoing transitions by min/1+max:
      for (let i = 0; i < s.values.length; i++) {
        const s0 = s.values[i]!;
        const numTransitions = a.getNumTransitions(s0);
        a.initTransition(s0, t);
        for (let j = 0; j < numTransitions; j++) {
          a.getNextTransition(t);
          points.add(t);
        }
      }

      if (points.count === 0) {
        // No outgoing transitions -- skip it
        continue;
      }

      points.sort();

      let lastPoint = -1;
      let accCount = 0;

      const r = s.state;
      for (let i = 0; i < points.count; i++) {
        const point = points.points[i]!.point;

        if (statesSet.upto > 0) {
          lassert(() => lastPoint !== -1);

          statesSet.computeHash();

          let q = newstate.get(statesSet.key());
          if (q === undefined) {
            q = b.createState();
            if (q >= maxDeterminizedStates) {
              throw new TooComplexToDeterminizeException(a, maxDeterminizedStates);
            }
            const p = statesSet.freeze(q);
            worklist.add(p);
            b.setAccept(q, accCount > 0);
            newstate.set(p.key(), q);
          } else {
            lassert(
              () => (accCount > 0 ? true : false) === b.isAccept(q!),
              () => "accCount=" + accCount + " vs existing accept=" + b.isAccept(q!) + " states=" + statesSet,
            );
          }

          // System.out.println("  add trans src=" + r + " dest=" + q + " min=" + lastPoint + " max=" + (point-1));

          b.addTransition(r, q, lastPoint, point - 1);
        }

        // process transitions that end on this point (closes an overlapping interval)
        let transitions = points.points[i]!.ends.transitions;
        let limit = points.points[i]!.ends.next;
        for (let j = 0; j < limit; j += 3) {
          const dest = transitions[j]!;
          statesSet.decr(dest);
          accCount -= a.isAccept(dest) ? 1 : 0;
        }
        points.points[i]!.ends.next = 0;

        // process transitions that start on this point (opens a new interval)
        transitions = points.points[i]!.starts.transitions;
        limit = points.points[i]!.starts.next;
        for (let j = 0; j < limit; j += 3) {
          const dest = transitions[j]!;
          statesSet.incr(dest);
          accCount += a.isAccept(dest) ? 1 : 0;
        }
        lastPoint = point;
        points.points[i]!.starts.next = 0;
      }
      points.reset();
      lassert(() => statesSet.upto === 0, () => "upto=" + statesSet.upto);
    }

    const result = b.finish();
    lassert(() => result.isDeterministic());
    return result;
  },

  /** Returns true if the given automaton accepts no strings. */
  isEmpty(a: Automaton): boolean {
    if (a.getNumStates() === 0) {
      // Common case: no states
      return true;
    }
    if (a.isAccept(0) === false && a.getNumTransitions(0) === 0) {
      // Common case: just one initial state
      return true;
    }
    if (a.isAccept(0) === true) {
      // Apparently common case: it accepts the damned empty string
      return false;
    }

    const workList = new Work<number>();
    const seen = new JavaBitSet(a.getNumStates());
    workList.add(0);
    seen.set(0);

    const t = new Transition();
    while (workList.isEmpty() === false) {
      const state = workList.removeFirst();
      if (a.isAccept(state)) {
        return false;
      }
      const count = a.initTransition(state, t);
      for (let i = 0; i < count; i++) {
        a.getNextTransition(t);
        if (seen.get(t.dest) === false) {
          workList.add(t.dest);
          seen.set(t.dest);
        }
      }
    }

    return true;
  },

  /** Returns true if the given automaton accepts all strings. The automaton must be minimized. */
  isTotal(a: Automaton, minAlphabet = MIN_CODE_POINT, maxAlphabet = MAX_CODE_POINT): boolean {
    if (a.isAccept(0) && a.getNumTransitions(0) === 1) {
      const t = new Transition();
      a.getTransition(0, 0, t);
      return t.dest === 0 && t.min === minAlphabet && t.max === maxAlphabet;
    }
    return false;
  },

  /** Returns true if the given string is accepted by the automaton (an {@link IntsRef} of code points, or a string). The input must be deterministic. */
  run(a: Automaton, s: string | IntsRef): boolean {
    lassert(() => a.isDeterministic());
    let state = 0;
    if (typeof s === "string") {
      for (let i = 0, cp = 0; i < s.length; i += cp > 0xffff ? 2 : 1) {
        const nextState = a.step(state, (cp = s.codePointAt(i)!));
        if (nextState === -1) {
          return false;
        }
        state = nextState;
      }
    } else {
      for (let i = 0; i < s.length; i++) {
        const nextState = a.step(state, s.ints[s.offset + i]!);
        if (nextState === -1) {
          return false;
        }
        state = nextState;
      }
    }
    return a.isAccept(state);
  },

  /** Removes transitions to dead states (a state is "dead" if it is not reachable from the initial state or no accept state is reachable from it.) */
  removeDeadStates(a: Automaton): Automaton {
    const numStates = a.getNumStates();
    const liveSet = getLiveStates(a);

    const map = new Int32Array(numStates);

    const result = new Automaton();
    for (let i = 0; i < numStates; i++) {
      if (liveSet.get(i)) {
        map[i] = result.createState();
        result.setAccept(map[i]!, a.isAccept(i));
      }
    }

    const t = new Transition();

    for (let i = 0; i < numStates; i++) {
      if (liveSet.get(i)) {
        const numTransitions = a.initTransition(i, t);
        // filter out transitions to dead states:
        for (let j = 0; j < numTransitions; j++) {
          a.getNextTransition(t);
          if (liveSet.get(t.dest)) {
            result.addTransition(map[i]!, map[t.dest]!, t.min, t.max);
          }
        }
      }
    }

    result.finishState();
    lassert(() => Operations.hasDeadStates(result) === false);
    return result;
  },

  /** Finds the largest entry whose value is less than or equal to c, or 0 if there is no such entry. */
  findIndex(c: number, points: Int32Array): number {
    let a = 0;
    let b = points.length;
    while (b - a > 1) {
      const d = (a + b) >>> 1;
      if (points[d]! > c) b = d;
      else if (points[d]! < c) a = d;
      else return d;
    }
    return a;
  },

  /** Returns true if the language of this automaton is finite. */
  isFinite(a: Automaton): boolean {
    if (a.getNumStates() === 0) {
      return true;
    }
    return isFiniteRec(new Transition(), a, 0, new JavaBitSet(a.getNumStates()), new JavaBitSet(a.getNumStates()));
  },

  /** Returns the longest string that is a prefix of all accepted strings and visits each state at most once. The automaton must be deterministic. */
  getCommonPrefix(a: Automaton): string {
    if (a.isDeterministic() === false) {
      throw new IllegalArgumentException("input automaton must be deterministic");
    }
    let b = "";
    const visited = new Set<number>();
    let s = 0;
    let done: boolean;
    const t = new Transition();
    do {
      done = true;
      visited.add(s);
      if (a.isAccept(s) === false && a.getNumTransitions(s) === 1) {
        a.getTransition(s, 0, t);
        if (t.min === t.max && !visited.has(t.dest)) {
          b += String.fromCodePoint(t.min);
          s = t.dest;
          done = false;
        }
      }
    } while (!done);

    return b;
  },

  /** Returns the longest BytesRef that is a prefix of all accepted strings and visits each state at most once. The automaton must be deterministic. */
  getCommonPrefixBytesRef(a: Automaton): BytesRef {
    const builder = new BytesRefBuilder();
    const visited = new Set<number>();
    let s = 0;
    let done: boolean;
    const t = new Transition();
    do {
      done = true;
      visited.add(s);
      if (a.isAccept(s) === false && a.getNumTransitions(s) === 1) {
        a.getTransition(s, 0, t);
        if (t.min === t.max && !visited.has(t.dest)) {
          builder.append(t.min & 0xff);
          s = t.dest;
          done = false;
        }
      }
    } while (!done);

    return builder.get();
  },

  /** If this automaton accepts a single input, return it. Else, return null. The automaton must be deterministic. */
  getSingleton(a: Automaton): IntsRef | null {
    if (a.isDeterministic() === false) {
      throw new IllegalArgumentException("input automaton must be deterministic");
    }
    const builder = new IntsRefBuilder();
    const visited = new Set<number>();
    let s = 0;
    const t = new Transition();
    while (true) {
      visited.add(s);
      if (a.isAccept(s) === false) {
        if (a.getNumTransitions(s) === 1) {
          a.getTransition(s, 0, t);
          if (t.min === t.max && !visited.has(t.dest)) {
            builder.append(t.min);
            s = t.dest;
            continue;
          }
        }
      } else if (a.getNumTransitions(s) === 0) {
        // Accept state and no outgoing transitions
        return builder.get();
      }

      // Anything else is not a singleton
      return null;
    }
  },

  /** Returns the longest BytesRef that is a suffix of all accepted strings. Worst case complexity: exponential in number of states (this calls determinize). */
  getCommonSuffixBytesRef(a: Automaton, maxDeterminizedStates: number): BytesRef {
    // reverse the language of the automaton, then reverse its common prefix.
    const r = Operations.determinize(Operations.reverse(a), maxDeterminizedStates);
    const ref = Operations.getCommonPrefixBytesRef(r);
    reverseBytes(ref);
    return ref;
  },

  /** Reverses the language of the given (non-empty) automaton, returning an automaton that accepts the reverse of all strings of the given one. */
  reverse(a: Automaton, initialStates: Set<number> | null = null): Automaton {
    if (Operations.isEmpty(a)) {
      return new Automaton();
    }

    const numStates = a.getNumStates();

    // Build a new automaton with all edges reversed
    const builder = new AutomatonBuilder();

    // Initial node; we'll add epsilon transitions in the end:
    builder.createState();

    for (let s = 0; s < numStates; s++) {
      builder.createState();
    }

    // Old initial state becomes new accept state:
    builder.setAccept(1, true);

    const t = new Transition();
    for (let s = 0; s < numStates; s++) {
      const numTransitions = a.getNumTransitions(s);
      a.initTransition(s, t);
      for (let i = 0; i < numTransitions; i++) {
        a.getNextTransition(t);
        builder.addTransition(t.dest + 1, s + 1, t.min, t.max);
      }
    }

    const result = builder.finish();

    let s = 0;
    const acceptStates = a.getAcceptStates();
    while (s < numStates && (s = acceptStates.nextSetBit(s)) !== -1) {
      result.addEpsilon(0, s + 1);
      if (initialStates !== null) {
        initialStates.add(s + 1);
      }
      s++;
    }

    result.finishState();

    return result;
  },

  /** Returns the set of accepted strings, assuming that at most <code>limit</code> strings are accepted. If more than <code>limit</code> strings are accepted, the first limit strings found are returned. If <code>limit</code> is -1, then the limit is infinite. If the {@link Automaton} has cycles then this method might throw {@code IllegalArgumentException}. */
  getFiniteStrings(a: Automaton, limit: number): IntsRef[] {
    const results = new Map<string, IntsRef>();
    const put = (r: IntsRef): void => {
      results.set(Array.prototype.join.call(r.ints.subarray(r.offset, r.offset + r.length), ","), r);
    };

    if (limit === -1 || limit > 0) {
      // OK
    } else {
      throw new IllegalArgumentException("limit must be -1 (which means no limit), or > 0; got: " + limit);
    }

    if (a.isAccept(0)) {
      // Special case the empty string, as usual:
      put(new IntsRef());
    }

    if (a.getNumTransitions(0) > 0 && (limit === -1 || results.size < limit)) {
      // Tracks which states are in the current path, for cycle detection:
      const numStates = a.getNumStates();
      const pathStates = new JavaBitSet(numStates);

      let nodes: Array<PathNode | undefined> = new Array<PathNode | undefined>(4);
      pathStates.set(0);
      const root = getNode(nodes, 0);
      root.resetState(a, 0);

      const string = new IntsRefBuilder();
      string.append(0);

      while (string.length() > 0) {
        const node = nodes[string.length() - 1]!;

        // Get next label leaving the current node:
        const label = node.nextLabel(a);

        if (label !== -1) {
          string.setIntAt(string.length() - 1, label);

          if (a.isAccept(node.to)) {
            // This transition leads to an accept state, so we save the current string:
            put(string.toIntsRef());
            if (results.size === limit) {
              break;
            }
          }

          if (a.getNumTransitions(node.to) !== 0) {
            // Now recurse: the destination of this transition has outgoing transitions:
            if (pathStates.get(node.to)) {
              throw new IllegalArgumentException("automaton has cycles");
            }
            pathStates.set(node.to);

            // Push node onto stack:
            if (nodes.length === string.length()) {
              const newNodes = new Array<PathNode | undefined>(ArrayUtil.oversize(nodes.length + 1, RamUsageEstimator.NUM_BYTES_OBJECT_REF));
              for (let i = 0; i < nodes.length; i++) newNodes[i] = nodes[i];
              nodes = newNodes;
            }
            getNode(nodes, string.length()).resetState(a, node.to);
            string.setLength(string.length() + 1);
            string.grow(string.length());
          }
        } else {
          // No more transitions leaving this state, pop/return back to previous state:
          lassert(() => pathStates.get(node.state));
          pathStates.clear(node.state);
          string.setLength(string.length() - 1);
        }
      }
    }

    return [...results.values()];
  },

  /** Returns a new (deterministic) automaton with the empty language... totalized: adds a dead state so every state has a transition for every label. The input must be deterministic. */
  totalize(a: Automaton): Automaton {
    const result = new Automaton();
    const numStates = a.getNumStates();
    for (let i = 0; i < numStates; i++) {
      result.createState();
      result.setAccept(i, a.isAccept(i));
    }

    const deadState = result.createState();
    result.addTransition(deadState, deadState, MIN_CODE_POINT, MAX_CODE_POINT);

    const t = new Transition();
    for (let i = 0; i < numStates; i++) {
      let maxi = MIN_CODE_POINT;
      const count = a.initTransition(i, t);
      for (let j = 0; j < count; j++) {
        a.getNextTransition(t);
        result.addTransition(i, t.dest, t.min, t.max);
        if (t.min > maxi) {
          result.addTransition(i, deadState, maxi, t.min - 1);
        }
        if (t.max + 1 > maxi) {
          maxi = t.max + 1;
        }
      }

      if (maxi <= MAX_CODE_POINT) {
        result.addTransition(i, deadState, maxi, MAX_CODE_POINT);
      }
    }

    result.finishState();
    return result;
  },
};
