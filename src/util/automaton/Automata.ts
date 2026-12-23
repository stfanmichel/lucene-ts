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

// Port of org.apache.lucene.util.automaton.Automata (Lucene 5.2.1).
// Deviation: Character.MIN_CODE_POINT / MAX_CODE_POINT are the constants below; chars are passed as code unit numbers.

import { IllegalArgumentException } from "../../errors.js";
import type { BytesRef } from "../BytesRef.js";
import { BytesRef as BytesRefClass } from "../BytesRef.js";
import { lassert } from "../assertions.js";
import { StringHelper } from "../StringHelper.js";
import { Automaton, AutomatonBuilder } from "./Automaton.js";
import { DaciukMihovAutomatonBuilder } from "./DaciukMihovAutomatonBuilder.js";
import { Operations } from "./Operations.js";

const MIN_CODE_POINT = 0;
const MAX_CODE_POINT = 0x10ffff;

/** Construction of basic automata. */
export const Automata = {
  /** Returns a new (deterministic) automaton with the empty language. */
  makeEmpty(): Automaton {
    const a = new Automaton();
    a.finishState();
    return a;
  },

  /** Returns a new (deterministic) automaton that accepts only the empty string. */
  makeEmptyString(): Automaton {
    const a = new Automaton();
    a.createState();
    a.setAccept(0, true);
    return a;
  },

  /** Returns a new (deterministic) automaton that accepts all strings. */
  makeAnyString(): Automaton {
    const a = new Automaton();
    const s = a.createState();
    a.setAccept(s, true);
    a.addTransition(s, s, MIN_CODE_POINT, MAX_CODE_POINT);
    a.finishState();
    return a;
  },

  /** Returns a new (deterministic) automaton that accepts all binary terms. */
  makeAnyBinary(): Automaton {
    const a = new Automaton();
    const s = a.createState();
    a.setAccept(s, true);
    a.addTransition(s, s, 0, 255);
    a.finishState();
    return a;
  },

  /** Returns a new (deterministic) automaton that accepts any single codepoint. */
  makeAnyChar(): Automaton {
    return Automata.makeCharRange(MIN_CODE_POINT, MAX_CODE_POINT);
  },

  /** Accept any single character starting from the specified state, returning the new state. */
  appendAnyChar(a: Automaton, state: number): number {
    const newState = a.createState();
    a.addTransition(state, newState, MIN_CODE_POINT, MAX_CODE_POINT);
    return newState;
  },

  /** Returns a new (deterministic) automaton that accepts a single codepoint of the given value. */
  makeChar(c: number): Automaton {
    return Automata.makeCharRange(c, c);
  },

  /** Appends the specified character to the specified state, returning a new state. */
  appendChar(a: Automaton, state: number, c: number): number {
    const newState = a.createState();
    a.addTransition(state, newState, c, c);
    return newState;
  },

  /** Returns a new (deterministic) automaton that accepts a single codepoint whose value is in the given interval (including both end points). */
  makeCharRange(min: number, max: number): Automaton {
    if (min > max) {
      return Automata.makeEmpty();
    }
    const a = new Automaton();
    const s1 = a.createState();
    const s2 = a.createState();
    a.setAccept(s2, true);
    a.addTransition(s1, s2, min, max);
    a.finishState();
    return a;
  },

  /** Constructs sub-automaton corresponding to decimal numbers of length x.substring(n).length(). */
  anyOfRightLength(builder: AutomatonBuilder, x: string, n: number): number {
    const s = builder.createState();
    if (x.length === n) {
      builder.setAccept(s, true);
    } else {
      builder.addTransition(s, Automata.anyOfRightLength(builder, x, n + 1), 48, 57);
    }
    return s;
  },

  /** Constructs sub-automaton corresponding to decimal numbers of value at least x.substring(n) and length x.substring(n).length(). */
  atLeast(builder: AutomatonBuilder, x: string, n: number, initials: number[], zeros: boolean): number {
    const s = builder.createState();
    if (x.length === n) {
      builder.setAccept(s, true);
    } else {
      if (zeros) {
        initials.push(s);
      }
      const c = x.charCodeAt(n);
      builder.addTransition(s, Automata.atLeast(builder, x, n + 1, initials, zeros && c === 48), c);
      if (c < 57) {
        builder.addTransition(s, Automata.anyOfRightLength(builder, x, n + 1), c + 1, 57);
      }
    }
    return s;
  },

  /** Constructs sub-automaton corresponding to decimal numbers of value at most x.substring(n) and length x.substring(n).length(). */
  atMost(builder: AutomatonBuilder, x: string, n: number): number {
    const s = builder.createState();
    if (x.length === n) {
      builder.setAccept(s, true);
    } else {
      const c = x.charCodeAt(n);
      builder.addTransition(s, Automata.atMost(builder, x, n + 1), c);
      if (c > 48) {
        builder.addTransition(s, Automata.anyOfRightLength(builder, x, n + 1), 48, c - 1);
      }
    }
    return s;
  },

  /** Constructs sub-automaton corresponding to decimal numbers of value between x.substring(n) and y.substring(n) and of length x.substring(n).length() (which must be equal to y.substring(n).length()). */
  between(builder: AutomatonBuilder, x: string, y: string, n: number, initials: number[], zeros: boolean): number {
    const s = builder.createState();
    if (x.length === n) {
      builder.setAccept(s, true);
    } else {
      if (zeros) {
        initials.push(s);
      }
      const cx = x.charCodeAt(n);
      const cy = y.charCodeAt(n);
      if (cx === cy) {
        builder.addTransition(s, Automata.between(builder, x, y, n + 1, initials, zeros && cx === 48), cx);
      } else {
        // cx<cy
        builder.addTransition(s, Automata.atLeast(builder, x, n + 1, initials, zeros && cx === 48), cx);
        builder.addTransition(s, Automata.atMost(builder, y, n + 1), cy);
        if (cx + 1 < cy) {
          builder.addTransition(s, Automata.anyOfRightLength(builder, x, n + 1), cx + 1, cy - 1);
        }
      }
    }
    return s;
  },

  suffixIsZeros(br: BytesRef, len: number): boolean {
    for (let i = len; i < br.length; i++) {
      if (br.bytes[br.offset + i] !== 0) {
        return false;
      }
    }
    return true;
  },

  /** Creates a new deterministic, minimal automaton accepting all binary terms in the specified interval. Note that unlike {@link #makeDecimalInterval}, the returned automaton is infinite, because terms behave like floating point numbers leading with a decimal point. However, in the special case where min == max, and both are inclusive, the automaton will be finite and accept exactly one term. */
  makeBinaryInterval(min: BytesRef | null, minInclusive: boolean, max: BytesRef | null, maxInclusive: boolean): Automaton {
    if (min === null && minInclusive === false) {
      throw new IllegalArgumentException("minInclusive must be true when min is null (open ended)");
    }

    if (max === null && maxInclusive === false) {
      throw new IllegalArgumentException("maxInclusive must be true when max is null (open ended)");
    }

    if (min === null) {
      min = new BytesRefClass();
      minInclusive = true;
    }

    let cmp: number;
    if (max !== null) {
      cmp = min.compareTo(max);
    } else {
      cmp = -1;
      if (min.length === 0 && minInclusive) {
        return Automata.makeAnyBinary();
      }
    }

    if (cmp === 0) {
      if (minInclusive === false || maxInclusive === false) {
        return Automata.makeEmpty();
      } else {
        return Automata.makeBinary(min);
      }
    } else if (cmp > 0) {
      // max < min
      return Automata.makeEmpty();
    }

    if (max !== null && StringHelper.startsWith(max, min) && Automata.suffixIsZeros(max, min.length)) {
      // Finite case: no sink state!

      let maxLength = max.length;
      const minLen = min.length;
      lassert(() => maxLength > minLen);

      // the == case was handled above
      // bar -> bar\0+
      if (maxInclusive === false) {
        maxLength--;
      }

      if (maxLength === min.length) {
        if (minInclusive === false) {
          return Automata.makeEmpty();
        } else {
          return Automata.makeBinary(min);
        }
      }

      const a = new Automaton();
      let lastState = a.createState();
      for (let i = 0; i < min.length; i++) {
        const state = a.createState();
        const label = min.bytes[min.offset + i]! & 0xff;
        a.addTransition(lastState, state, label);
        lastState = state;
      }

      if (minInclusive) {
        a.setAccept(lastState, true);
      }

      for (let i = min.length; i < maxLength; i++) {
        const state = a.createState();
        a.addTransition(lastState, state, 0);
        a.setAccept(state, true);
        lastState = state;
      }
      a.finishState();
      return a;
    }

    const a = new Automaton();
    const startState = a.createState();

    const sinkState = a.createState();
    a.setAccept(sinkState, true);

    // This state accepts all suffixes:
    a.addTransition(sinkState, sinkState, 0, 255);

    let equalPrefix = true;
    let lastState = startState;
    let firstMaxState = -1;
    let sharedPrefixLength = 0;
    for (let i = 0; i < min.length; i++) {
      const minLabel = min.bytes[min.offset + i]! & 0xff;

      let maxLabel: number;
      if (max !== null && equalPrefix && i < max.length) {
        maxLabel = max.bytes[max.offset + i]! & 0xff;
      } else {
        maxLabel = -1;
      }

      let nextState: number;
      if (minInclusive && i === min.length - 1 && (equalPrefix === false || minLabel !== maxLabel)) {
        nextState = sinkState;
      } else {
        nextState = a.createState();
      }

      if (equalPrefix) {
        if (minLabel === maxLabel) {
          // Still in shared prefix
          a.addTransition(lastState, nextState, minLabel);
        } else if (max === null) {
          equalPrefix = false;
          sharedPrefixLength = 0;
          a.addTransition(lastState, sinkState, minLabel + 1, 0xff);
          a.addTransition(lastState, nextState, minLabel);
        } else {
          // This is the first point where min & max diverge:
          lassert(() => maxLabel > minLabel);

          a.addTransition(lastState, nextState, minLabel);

          if (maxLabel > minLabel + 1) {
            a.addTransition(lastState, sinkState, minLabel + 1, maxLabel - 1);
          }

          // Now fork off path for max:
          if (maxInclusive || i < max.length - 1) {
            firstMaxState = a.createState();
            if (i < max.length - 1) {
              a.setAccept(firstMaxState, true);
            }
            a.addTransition(lastState, firstMaxState, maxLabel);
          }
          equalPrefix = false;
          sharedPrefixLength = i;
        }
      } else {
        // OK, already diverged:
        a.addTransition(lastState, nextState, minLabel);
        if (minLabel < 255) {
          a.addTransition(lastState, sinkState, minLabel + 1, 255);
        }
      }
      lastState = nextState;
    }

    // Accept any suffix appended to the min term:
    if (equalPrefix === false && lastState !== sinkState && lastState !== startState) {
      a.addTransition(lastState, sinkState, 0, 255);
    }

    if (minInclusive) {
      // Accept exactly the min term:
      a.setAccept(lastState, true);
    }

    if (max !== null) {
      // Now do max:
      if (firstMaxState === -1) {
        // Min was a full prefix of max
        sharedPrefixLength = min.length;
      } else {
        lastState = firstMaxState;
        sharedPrefixLength++;
      }
      for (let i = sharedPrefixLength; i < max.length; i++) {
        const maxLabel = max.bytes[max.offset + i]! & 0xff;
        if (maxLabel > 0) {
          a.addTransition(lastState, sinkState, 0, maxLabel - 1);
        }
        if (maxInclusive || i < max.length - 1) {
          const nextState = a.createState();
          if (i < max.length - 1) {
            a.setAccept(nextState, true);
          }
          a.addTransition(lastState, nextState, maxLabel);
          lastState = nextState;
        }
      }

      if (maxInclusive) {
        a.setAccept(lastState, true);
      }
    }

    a.finishState();

    lassert(() => a.isDeterministic(), () => a.toDot());

    return a;
  },

  /** Returns a new automaton that accepts strings representing decimal (base 10) non-negative integers in the given interval. */
  makeDecimalInterval(min: number, max: number, digits: number): Automaton {
    let x = String(min);
    let y = String(max);
    if (min > max || (digits > 0 && y.length > digits)) {
      throw new IllegalArgumentException();
    }
    let d: number;
    if (digits > 0) d = digits;
    else d = y.length;
    let bx = "";
    for (let i = x.length; i < d; i++) {
      bx += "0";
    }
    bx += x;
    x = bx;
    let by = "";
    for (let i = y.length; i < d; i++) {
      by += "0";
    }
    by += y;
    y = by;

    const builder = new AutomatonBuilder();

    if (digits <= 0) {
      // Reserve the starting state:
      builder.createState();
    }
    const initials: number[] = [];
    Automata.between(builder, x, y, 0, initials, digits <= 0);
    const a1 = builder.finish();

    if (digits <= 0) {
      a1.addTransition(0, 0, 48);
      for (const p of initials) {
        a1.addEpsilon(0, p);
      }
      a1.finishState();
    }

    return a1;
  },

  /** Returns a new (deterministic) automaton that accepts the single given string, or the given code points word[offset..offset+length). */
  makeString(s: string | ArrayLike<number>, offset?: number, length?: number): Automaton {
    if (typeof s !== "string") {
      const a = new Automaton();
      a.createState();
      let st = 0;
      for (let i = offset!; i < offset! + length!; i++) {
        const s2 = a.createState();
        a.addTransition(st, s2, s[i]!);
        st = s2;
      }
      a.setAccept(st, true);
      a.finishState();
      return a;
    }
    const a = new Automaton();
    let lastState = a.createState();
    for (let i = 0, cp = 0; i < s.length; i += cp > 0xffff ? 2 : 1) {
      const state = a.createState();
      cp = s.codePointAt(i)!;
      a.addTransition(lastState, state, cp);
      lastState = state;
    }

    a.setAccept(lastState, true);
    a.finishState();

    lassert(() => a.isDeterministic());
    lassert(() => Operations.hasDeadStates(a) === false);

    return a;
  },

  /** Returns a new (deterministic) automaton that accepts the single given binary term. */
  makeBinary(term: BytesRef): Automaton {
    const a = new Automaton();
    let lastState = a.createState();
    for (let i = 0; i < term.length; i++) {
      const state = a.createState();
      const label = term.bytes[term.offset + i]! & 0xff;
      a.addTransition(lastState, state, label);
      lastState = state;
    }

    a.setAccept(lastState, true);
    a.finishState();

    lassert(() => a.isDeterministic());
    lassert(() => Operations.hasDeadStates(a) === false);

    return a;
  },

  /** Returns a new (deterministic and minimal) automaton that accepts the union of the given collection of {@link BytesRef}s representing UTF-8 encoded strings. */
  makeStringUnion(utf8Strings: readonly BytesRef[]): Automaton {
    if (utf8Strings.length === 0) {
      return Automata.makeEmpty();
    } else {
      return DaciukMihovAutomatonBuilder.build(utf8Strings);
    }
  },
};
