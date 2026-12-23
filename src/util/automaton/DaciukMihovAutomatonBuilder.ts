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

// Port of org.apache.lucene.util.automaton.DaciukMihovAutomatonBuilder (Lucene 5.2.1).
// Deviation: input strings are decoded UTF-8 -> UTF-32 code points directly (no CharsRef); the state registry
// (Java HashMap with identity-based equals on children) is a Map keyed by a string of child ids.

import { IllegalStateException } from "../../errors.js";
import type { BytesRef } from "../BytesRef.js";
import { lassert } from "../assertions.js";
import { UnicodeUtil } from "../UnicodeUtil.js";
import { type Automaton, AutomatonBuilder } from "./Automaton.js";

let nextId = 0;

/** State with <code>char</code> labels on transitions. */
class State {
  static readonly NO_LABELS = new Int32Array(0);

  /** Labels of outgoing transitions. Indexed identically to {@link #states}. Labels must be sorted lexicographically. */
  labels: Int32Array = State.NO_LABELS;

  /** States reachable from outgoing transitions. Indexed identically to {@link #labels}. */
  states: State[] = [];

  /** <code>true</code> if this state corresponds to the end of at least one input sequence. */
  is_final = false;

  readonly id = nextId++;

  /** Returns the target state of a transition leaving this state and labeled with <code>label</code>. If no such transition exists, returns <code>null</code>. */
  getState(label: number): State | null {
    const index = binarySearch(this.labels, label);
    return index >= 0 ? this.states[index]! : null;
  }

  /** value key: same is_final, labels and (identical) child states */
  key(): string {
    return (this.is_final ? "1" : "0") + "|" + this.labels.join(",") + "|" + this.states.map((s) => s.id).join(",");
  }

  /** Returns <code>true</code> if this state has any children (outgoing transitions). */
  hasChildren(): boolean {
    return this.labels.length > 0;
  }

  /** Create a new outgoing transition labeled <code>label</code> and return the newly created target state for this transition. */
  newState(label: number): State {
    lassert(() => binarySearch(this.labels, label) < 0, () => "State already has transition labeled: " + label);

    const nl = new Int32Array(this.labels.length + 1);
    nl.set(this.labels);
    this.labels = nl;
    this.labels[this.labels.length - 1] = label;
    const s = new State();
    this.states.push(s);
    return s;
  }

  /** Return the most recent transitions's target state. */
  lastChild(): State {
    lassert(() => this.hasChildren(), () => "No outgoing transitions.");
    return this.states[this.states.length - 1]!;
  }

  /** Return the associated state if the most recent transition is labeled with <code>label</code>. */
  lastChildWithLabel(label: number): State | null {
    const index = this.labels.length - 1;
    let s: State | null = null;
    if (index >= 0 && this.labels[index] === label) {
      s = this.states[index]!;
    }
    lassert(() => s === this.getState(label));
    return s;
  }

  /** Replace the last added outgoing transition's target state with the given state. */
  replaceLastChild(state: State): void {
    lassert(() => this.hasChildren(), () => "No outgoing transitions.");
    this.states[this.states.length - 1] = state;
  }
}

function binarySearch(a: Int32Array, key: number): number {
  let lo = 0;
  let hi = a.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const v = a[mid]!;
    if (v < key) lo = mid + 1;
    else if (v > key) hi = mid - 1;
    else return mid;
  }
  return -(lo + 1);
}

/** Builds a minimal, deterministic {@link Automaton} that accepts a set of strings. The algorithm requires sorted input data, but is very fast (nearly linear with the input size). */
export class DaciukMihovAutomatonBuilder {
  /** DFSA state registry. */
  private stateRegistry: Map<string, State> | null = new Map();

  /** Root automaton state. */
  private readonly root = new State();

  /** Add another character sequence to this automaton. The sequence must be lexicographically larger or equal compared to any previous sequences added to this automaton (the input must be sorted). */
  add(current: ArrayLike<number>, max: number): void {
    lassert(() => this.stateRegistry !== null, () => "Automaton already built.");

    // Descend in the automaton (find matching prefix).
    let pos = 0;
    let next: State | null;
    let state = this.root;
    while (pos < max && (next = state.lastChildWithLabel(current[pos]!)) !== null) {
      state = next;
      pos++;
    }

    if (state.hasChildren()) this.replaceOrRegister(state);

    this.addSuffix(state, current, max, pos);
  }

  /** Finalize the automaton and return the root state. No more strings can be added to the builder after this call. */
  complete(): State {
    if (this.stateRegistry === null) throw new IllegalStateException();

    if (this.root.hasChildren()) this.replaceOrRegister(this.root);

    this.stateRegistry = null;
    return this.root;
  }

  /** Internal recursive traversal for conversion. */
  private static convert(a: AutomatonBuilder, s: State, visited: Map<State, number>): number {
    let converted = visited.get(s);
    if (converted !== undefined) {
      return converted;
    }

    converted = a.createState();
    a.setAccept(converted, s.is_final);

    visited.set(s, converted);
    let i = 0;
    const labels = s.labels;
    for (const target of s.states) {
      a.addTransition(converted, DaciukMihovAutomatonBuilder.convert(a, target, visited), labels[i++]!);
    }

    return converted;
  }

  /** Build a minimal, deterministic automaton from a sorted list of {@link BytesRef} representing strings in UTF-8. These strings must be binary-sorted. */
  static build(input: readonly BytesRef[]): Automaton {
    const builder = new DaciukMihovAutomatonBuilder();

    for (const b of input) {
      const ints = new Int32Array(b.length);
      const len = UnicodeUtil.UTF8toUTF32(b, ints);
      builder.add(ints, len);
    }

    const a = new AutomatonBuilder();
    DaciukMihovAutomatonBuilder.convert(a, builder.complete(), new Map());
    return a.finish();
  }

  private replaceOrRegister(state: State): void {
    const child = state.lastChild();

    if (child.hasChildren()) this.replaceOrRegister(child);

    const key = child.key();
    const registered = this.stateRegistry!.get(key);
    if (registered !== undefined) {
      state.replaceLastChild(registered);
    } else {
      this.stateRegistry!.set(key, child);
    }
  }

  /** Add a suffix of <code>current</code> starting at <code>fromIndex</code> (inclusive) to state <code>state</code>. */
  private addSuffix(state: State, current: ArrayLike<number>, len: number, fromIndex: number): void {
    while (fromIndex < len) {
      const cp = current[fromIndex]!;
      state = state.newState(cp);
      fromIndex++;
    }
    state.is_final = true;
  }
}

