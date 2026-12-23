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

// Port of org.apache.lucene.util.automaton.CompiledAutomaton (Lucene 5.2.1).
// Deviation: hashCode uses the enum ordinal (Java: identity hash of the enum constant, i.e. unstable).

import { RuntimeException } from "../../errors.js";
import type { Terms } from "../../index/Terms.js";
import { TermsEnum } from "../../index/TermsEnum.js";
import { SingleTermsEnum } from "../../index/SingleTermsEnum.js";
import { BytesRef } from "../BytesRef.js";
import type { BytesRefBuilder } from "../BytesRefBuilder.js";
import { lassert } from "../assertions.js";
import { StringHelper } from "../StringHelper.js";
import { UnicodeUtil } from "../UnicodeUtil.js";
import { Automaton } from "./Automaton.js";
import { ByteRunAutomaton } from "./ByteRunAutomaton.js";
import { Operations } from "./Operations.js";
import { Transition } from "./Transition.js";
import { UTF32ToUTF8 } from "./UTF32ToUTF8.js";

/** Automata are compiled into different internal forms for the most efficient execution depending upon the language they accept. */
export enum AUTOMATON_TYPE {
  /** Automaton that accepts no strings. */
  NONE,
  /** Automaton that accepts all possible strings. */
  ALL,
  /** Automaton that accepts only a single fixed string. */
  SINGLE,
  /** Catch-all for any other automata. */
  NORMAL,
}

/** Immutable class holding compiled details for a given Automaton. The Automaton is deterministic, must not have dead states but is not necessarily minimal. */
export class CompiledAutomaton {
  static readonly AUTOMATON_TYPE = AUTOMATON_TYPE;

  readonly type: AUTOMATON_TYPE;

  /** For {@link AUTOMATON_TYPE#SINGLE} this is the singleton term. */
  readonly term: BytesRef | null;

  /** Matcher for quickly determining if a byte[] is accepted. only valid for {@link AUTOMATON_TYPE#NORMAL}. */
  readonly runAutomaton: ByteRunAutomaton | null;

  /** Two dimensional array of transitions, indexed by state number for traversal. The state numbering is consistent with {@link #runAutomaton}. Only valid for {@link AUTOMATON_TYPE#NORMAL}. */
  readonly automaton: Automaton | null;

  /** Shared common suffix accepted by the automaton. Only valid for {@link AUTOMATON_TYPE#NORMAL}, and only when the automaton accepts an infinite language. */
  readonly commonSuffixRef: BytesRef | null;

  /** Indicates if the automaton accepts a finite set of strings. Null if this was not computed. Only valid for {@link AUTOMATON_TYPE#NORMAL}. */
  readonly finite: boolean | null;

  /** @internal */
  readonly sinkState: number;

  private readonly transition = new Transition();

  /** Create this, passing simplify=true and finite=null, so that we try to simplify the automaton and determine if it is finite. */
  constructor(automaton: Automaton, finite: boolean | null = null, simplify = true, maxDeterminizedStates: number = Operations.DEFAULT_MAX_DETERMINIZED_STATES, isBinary = false) {
    if (automaton.getNumStates() === 0) {
      automaton = new Automaton();
      automaton.createState();
    }

    if (simplify) {
      // Test whether the automaton is a "simple" form and if so, don't create a runAutomaton. Note that on a large automaton these tests could be costly:

      if (Operations.isEmpty(automaton)) {
        // matches nothing
        this.type = AUTOMATON_TYPE.NONE;
        this.term = null;
        this.commonSuffixRef = null;
        this.runAutomaton = null;
        this.automaton = null;
        this.finite = null;
        this.sinkState = -1;
        return;
      }

      let isTotal: boolean;
      // NOTE: only approximate, because automaton may not be minimal:
      if (isBinary) {
        isTotal = Operations.isTotal(automaton, 0, 0xff);
      } else {
        isTotal = Operations.isTotal(automaton);
      }

      if (isTotal) {
        // matches all possible strings
        this.type = AUTOMATON_TYPE.ALL;
        this.term = null;
        this.commonSuffixRef = null;
        this.runAutomaton = null;
        this.automaton = null;
        this.finite = null;
        this.sinkState = -1;
        return;
      }

      automaton = Operations.determinize(automaton, maxDeterminizedStates);

      const singleton = Operations.getSingleton(automaton);

      if (singleton !== null) {
        // matches a fixed string
        this.type = AUTOMATON_TYPE.SINGLE;
        this.commonSuffixRef = null;
        this.runAutomaton = null;
        this.automaton = null;
        this.finite = null;

        if (isBinary) {
          this.term = StringHelper.intsRefToBytesRef(singleton);
        } else {
          this.term = new BytesRef(UnicodeUtil.newString(singleton.ints, singleton.offset, singleton.length));
        }
        this.sinkState = -1;
        return;
      }
    }

    this.type = AUTOMATON_TYPE.NORMAL;
    this.term = null;

    if (finite === null) {
      this.finite = Operations.isFinite(automaton);
    } else {
      this.finite = finite;
    }

    let binary: Automaton;
    if (isBinary) {
      // Caller already built binary automaton themselves, e.g. PrefixQuery does this since it can be provided with a binary (not necessarily UTF8!) term:
      binary = automaton;
    } else {
      // Incoming automaton is unicode, and we must convert to UTF8 to match what's in the index:
      binary = new UTF32ToUTF8().convert(automaton);
    }

    // compute a common suffix for infinite DFAs, this is an optimization for "leading wildcard" so don't burn cycles on it if the DFA is finite, or largeish
    if (this.finite) {
      this.commonSuffixRef = null;
    } else {
      const suffix = Operations.getCommonSuffixBytesRef(binary, maxDeterminizedStates);
      if (suffix.length === 0) {
        this.commonSuffixRef = null;
      } else {
        this.commonSuffixRef = suffix;
      }
    }

    // This will determinize the binary automaton for us:
    this.runAutomaton = new ByteRunAutomaton(binary, true, maxDeterminizedStates);

    this.automaton = this.runAutomaton.automaton;

    // TODO: this is a bit fragile because if the automaton is not minimized there could be more than 1 sink state but auto-prefix will fail to run for those:
    this.sinkState = CompiledAutomaton.findSinkState(this.automaton);
  }

  /** If this automaton has a sink state, i.e. a state that is accepting and has only a transition to itself with a range of 0 .. 255, return its state number, else -1. */
  private static findSinkState(automaton: Automaton): number {
    const numStates = automaton.getNumStates();
    const t = new Transition();
    let foundState = -1;
    for (let s = 0; s < numStates; s++) {
      if (automaton.isAccept(s)) {
        const count = automaton.initTransition(s, t);
        let isSinkState = false;
        for (let i = 0; i < count; i++) {
          automaton.getNextTransition(t);
          if (t.dest === s && t.min === 0 && t.max === 0xff) {
            isSinkState = true;
            break;
          }
        }
        if (isSinkState) {
          foundState = s;
          break;
        }
      }
    }

    return foundState;
  }

  /** @internal package-private in Java */
  private addTail(state: number, term: BytesRefBuilder, idx: number, leadLabel: number): BytesRef {
    const automaton = this.automaton!;
    const transition = this.transition;
    // Find biggest transition that's < label
    // TODO: use binary search here
    let maxIndex = -1;
    let numTransitions = automaton.initTransition(state, transition);
    for (let i = 0; i < numTransitions; i++) {
      automaton.getNextTransition(transition);
      if (transition.min < leadLabel) {
        maxIndex = i;
      } else {
        // Transitions are alway sorted
        break;
      }
    }

    lassert(() => maxIndex !== -1);

    automaton.getTransition(state, maxIndex, transition);

    let floorLabel: number;
    if (transition.max > leadLabel - 1) {
      floorLabel = leadLabel - 1;
    } else {
      floorLabel = transition.max;
    }
    term.grow(1 + idx);
    term.setByteAt(idx, floorLabel);

    state = transition.dest;
    idx++;

    // Push down to max accepted string:
    while (true) {
      numTransitions = automaton.getNumTransitions(state);
      if (numTransitions === 0) {
        lassert(() => this.runAutomaton!.isAccept(state));
        term.setLength(idx);
        return term.get();
      } else {
        // We are pushing "top" -- so get last label of the last transition:
        automaton.getTransition(state, numTransitions - 1, transition);
        term.grow(1 + idx);
        term.setByteAt(idx, transition.max);
        state = transition.dest;
        idx++;
      }
    }
  }

  /** Return a {@link TermsEnum} intersecting the provided {@link Terms} with the terms accepted by this automaton. */
  getTermsEnum(terms: Terms): TermsEnum {
    switch (this.type) {
      case AUTOMATON_TYPE.NONE:
        return TermsEnum.EMPTY;
      case AUTOMATON_TYPE.ALL:
        return terms.iterator();
      case AUTOMATON_TYPE.SINGLE:
        return new SingleTermsEnum(terms.iterator(), this.term!);
      case AUTOMATON_TYPE.NORMAL:
        return terms.intersect(this, null);
      default:
        // unreachable
        throw new RuntimeException("unhandled case");
    }
  }

  /** Finds largest term accepted by this Automaton, that's <= the provided input term. The result is placed in output; it's fine for output and input to point to the same bytes. The returned result is either the provided output, or null if there is no floor term (ie, the provided input term is before the first term accepted by this Automaton). */
  floor(input: BytesRef, output: BytesRefBuilder): BytesRef | null {
    const runAutomaton = this.runAutomaton!;
    const automaton = this.automaton!;
    const transition = this.transition;
    let state = runAutomaton.getInitialState();

    // Special case empty string:
    if (input.length === 0) {
      if (runAutomaton.isAccept(state)) {
        output.clear();
        return output.get();
      } else {
        return null;
      }
    }

    const stack: number[] = [];

    let idx = 0;
    while (true) {
      let label = input.bytes[input.offset + idx]! & 0xff;
      let nextState = runAutomaton.step(state, label);

      if (idx === input.length - 1) {
        if (nextState !== -1 && runAutomaton.isAccept(nextState)) {
          // Input string is accepted
          output.grow(1 + idx);
          output.setByteAt(idx, label);
          output.setLength(input.length);
          return output.get();
        } else {
          nextState = -1;
        }
      }

      if (nextState === -1) {
        // Pop back to a state that has a transition <= our label:
        while (true) {
          const numTransitions = automaton.getNumTransitions(state);
          if (numTransitions === 0) {
            lassert(() => runAutomaton.isAccept(state));
            output.setLength(idx);
            return output.get();
          } else {
            automaton.getTransition(state, 0, transition);
            if (label - 1 < transition.min) {
              if (runAutomaton.isAccept(state)) {
                output.setLength(idx);
                return output.get();
              }
              if (stack.length === 0) {
                // No floor term:
                return null;
              } else {
                // pop
                state = stack.pop()!;
                idx--;
                label = input.bytes[input.offset + idx]! & 0xff;
              }
            } else {
              break;
            }
          }
        }

        // Find biggest transition that's < label, and append the max accepted suffix under that transition:
        return this.addTail(state, output, idx, label);
      } else {
        output.grow(1 + idx);
        output.setByteAt(idx, label);
        stack.push(state);
        state = nextState;
        idx++;
      }
    }
  }

  hashCode(): number {
    const prime = 31;
    let result = 1;
    result = (Math.imul(prime, result) + (this.runAutomaton === null ? 0 : this.runAutomaton.hashCode())) | 0;
    result = (Math.imul(prime, result) + (this.term === null ? 0 : this.term.hashCode())) | 0;
    result = (Math.imul(prime, result) + this.type) | 0;
    return result;
  }

  equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if ((obj as object).constructor !== this.constructor) return false;
    const other = obj as CompiledAutomaton;
    if (this.type !== other.type) return false;
    if (this.type === AUTOMATON_TYPE.SINGLE) {
      if (!this.term!.equals(other.term)) return false;
    } else if (this.type === AUTOMATON_TYPE.NORMAL) {
      if (!this.runAutomaton!.equals(other.runAutomaton)) return false;
    }

    return true;
  }
}
