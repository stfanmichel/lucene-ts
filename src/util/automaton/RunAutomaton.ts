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

// Port of org.apache.lucene.util.automaton.RunAutomaton (Lucene 5.2.1).

import { Automaton } from "./Automaton.js";
import { Operations } from "./Operations.js";

/**
 * Finite-state automaton with fast run operation. The initial state is always 0.
 * @lucene.experimental
 */
export abstract class RunAutomaton {
  /** @internal package-private in Java */
  readonly automaton: Automaton;
  /** @internal */
  readonly maxInterval: number;
  /** @internal */
  readonly size: number;
  /** @internal */
  readonly accept: boolean[];
  /** @internal */
  readonly initial: number;
  /** @internal delta(state,c) = transitions[state*points.length + getCharClass(c)] */
  readonly transitions: Int32Array;
  /** @internal char interval start points */
  readonly points: Int32Array;
  /** @internal map from char number to class */
  readonly classmap: Int32Array | null;

  /** Constructs a new <code>RunAutomaton</code> from a deterministic <code>Automaton</code>. */
  protected constructor(a: Automaton, maxInterval: number, tableize: boolean, maxDeterminizedStates: number = Operations.DEFAULT_MAX_DETERMINIZED_STATES) {
    this.maxInterval = maxInterval;
    a = Operations.determinize(a, maxDeterminizedStates);
    this.automaton = a;
    this.points = a.getStartPoints();
    this.initial = 0;
    this.size = Math.max(1, a.getNumStates());
    this.accept = new Array<boolean>(this.size).fill(false);
    this.transitions = new Int32Array(this.size * this.points.length).fill(-1);
    for (let n = 0; n < this.size; n++) {
      this.accept[n] = a.isAccept(n);
      for (let c = 0; c < this.points.length; c++) {
        const dest = a.step(n, this.points[c]!);
        this.transitions[n * this.points.length + c] = dest;
      }
    }

    /* Java 1.4 idiom: classmap lookup tables for the char -> class mapping */
    if (tableize) {
      this.classmap = new Int32Array(maxInterval + 1);
      let i = 0;
      for (let j = 0; j <= maxInterval; j++) {
        if (i + 1 < this.points.length && j === this.points[i + 1]) {
          i++;
        }
        this.classmap[j] = i;
      }
    } else {
      this.classmap = null;
    }
  }

  /** Returns a string representation of this automaton. */
  toString(): string {
    const b = { s: "" };
    b.s += "initial state: " + this.initial + "\n";
    for (let i = 0; i < this.size; i++) {
      b.s += "state " + i;
      if (this.accept[i]) b.s += " [accept]:\n";
      else b.s += " [reject]:\n";
      for (let j = 0; j < this.points.length; j++) {
        const k = this.transitions[i * this.points.length + j]!;
        if (k !== -1) {
          const min = this.points[j]!;
          let max: number;
          if (j + 1 < this.points.length) max = this.points[j + 1]! - 1;
          else max = this.maxInterval;
          b.s += " ";
          Automaton.appendCharString(min, b);
          if (min !== max) {
            b.s += "-";
            Automaton.appendCharString(max, b);
          }
          b.s += " -> " + k + "\n";
        }
      }
    }
    return b.s;
  }

  /** Returns number of states in automaton. */
  getSize(): number {
    return this.size;
  }

  /** Returns acceptance status for given state. */
  isAccept(state: number): boolean {
    return this.accept[state]!;
  }

  /** Returns initial state. */
  getInitialState(): number {
    return this.initial;
  }

  /** Returns array of codepoint class interval start points. The array should not be modified by the caller. */
  getCharIntervals(): Int32Array {
    return this.points.slice();
  }

  /** Gets character class of given codepoint */
  getCharClass(c: number): number {
    return Operations.findIndex(c, this.points);
  }

  /** Returns the state obtained by reading the given char from the given state. Returns -1 if not obtaining any such state. (If the original <code>Automaton</code> had no dead states, -1 is returned here if and only if a dead state is entered in an equivalent automaton with a total transition function.) */
  step(state: number, c: number): number {
    if (this.classmap === null) {
      return this.transitions[state * this.points.length + this.getCharClass(c)]!;
    } else {
      return this.transitions[state * this.points.length + this.classmap[c]!]!;
    }
  }

  hashCode(): number {
    const prime = 31;
    let result = 1;
    result = (Math.imul(prime, result) + this.initial) | 0;
    result = (Math.imul(prime, result) + this.maxInterval) | 0;
    result = (Math.imul(prime, result) + this.points.length) | 0;
    result = (Math.imul(prime, result) + this.size) | 0;
    return result;
  }

  equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if ((obj as object).constructor !== this.constructor) return false;
    const other = obj as RunAutomaton;
    if (this.initial !== other.initial) return false;
    if (this.maxInterval !== other.maxInterval) return false;
    if (this.size !== other.size) return false;
    if (this.points.length !== other.points.length || this.points.some((v, i) => v !== other.points[i])) return false;
    if (this.accept.some((v, i) => v !== other.accept[i])) return false;
    if (this.transitions.length !== other.transitions.length || this.transitions.some((v, i) => v !== other.transitions[i])) return false;
    return true;
  }
}
