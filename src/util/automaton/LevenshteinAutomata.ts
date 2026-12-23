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
// Port of org.apache.lucene.util.automaton.LevenshteinAutomata (Lucene 5.2.1).

import { IllegalArgumentException } from "../../errors.js";
import { UnicodeUtil } from "../UnicodeUtil.js";
import { Automata } from "./Automata.js";
import { Automaton } from "./Automaton.js";
import { Lev1ParametricDescription } from "./Lev1ParametricDescription.js";
import { Lev1TParametricDescription } from "./Lev1TParametricDescription.js";
import { Lev2ParametricDescription } from "./Lev2ParametricDescription.js";
import { Lev2TParametricDescription } from "./Lev2TParametricDescription.js";
import { ParametricDescription } from "./ParametricDescription.js";

const MAX_CODE_POINT = 0x10ffff;

function codePoints(input: string): Int32Array {
  const out: number[] = [];
  for (let i = 0; i < input.length; ) {
    const cp = input.codePointAt(i)!;
    out.push(cp);
    i += cp >= 0x10000 ? 2 : 1;
  }
  return Int32Array.from(out);
}

/** Class to construct DFAs that match a word within some edit distance. */
export class LevenshteinAutomata {
  /** Maximum edit distance this class can generate an automaton for. */
  static readonly MAXIMUM_SUPPORTED_DISTANCE = 2;
  static readonly ParametricDescription = ParametricDescription;

  /** @internal */ readonly word: Int32Array;
  /** @internal */ readonly alphabet: Int32Array;
  /** @internal */ readonly alphaMax: number;
  /** @internal */ readonly rangeLower: Int32Array;
  /** @internal */ readonly rangeUpper: Int32Array;
  /** @internal */ numRanges = 0;
  /** @internal */ descriptions: (ParametricDescription | null)[];

  /** Create a new LevenshteinAutomata for some input String (or code points with alphaMax). */
  constructor(input: string, withTranspositions: boolean);
  constructor(word: Int32Array | number[], alphaMax: number, withTranspositions: boolean);
  constructor(a: string | Int32Array | number[], b: boolean | number, c?: boolean) {
    let word: Int32Array;
    let alphaMax: number;
    let withTranspositions: boolean;
    if (typeof a === "string") {
      word = codePoints(a);
      alphaMax = MAX_CODE_POINT;
      withTranspositions = b as boolean;
    } else {
      word = a instanceof Int32Array ? a : Int32Array.from(a);
      alphaMax = b as number;
      withTranspositions = c as boolean;
    }
    this.word = word;
    this.alphaMax = alphaMax;

    // calculate the alphabet
    const set = new Set<number>();
    for (let i = 0; i < word.length; i++) {
      const v = word[i];
      if (v > alphaMax) throw new IllegalArgumentException("alphaMax exceeded by symbol " + v + " in word");
      set.add(v);
    }
    this.alphabet = Int32Array.from([...set].sort((x, y) => x - y));

    this.rangeLower = new Int32Array(this.alphabet.length + 2);
    this.rangeUpper = new Int32Array(this.alphabet.length + 2);
    // calculate the unicode range intervals that exclude the alphabet
    let lower = 0;
    for (let i = 0; i < this.alphabet.length; i++) {
      const higher = this.alphabet[i];
      if (higher > lower) {
        this.rangeLower[this.numRanges] = lower;
        this.rangeUpper[this.numRanges] = higher - 1;
        this.numRanges++;
      }
      lower = higher + 1;
    }
    /* add the final endpoint */
    if (lower <= alphaMax) {
      this.rangeLower[this.numRanges] = lower;
      this.rangeUpper[this.numRanges] = alphaMax;
      this.numRanges++;
    }

    this.descriptions = [
      null,
      withTranspositions ? new Lev1TParametricDescription(word.length) : new Lev1ParametricDescription(word.length),
      withTranspositions ? new Lev2TParametricDescription(word.length) : new Lev2ParametricDescription(word.length),
    ];
  }

  /**
   * Compute a DFA that accepts all strings within an edit distance of n. If a prefix is given, it is prepended to the accepted strings.
   * Returns null when n is not supported.
   */
  toAutomaton(n: number, prefix: string | null = ""): Automaton | null {
    if (n === 0) {
      return Automata.makeString((prefix ?? "") + UnicodeUtil.newString(this.word, 0, this.word.length));
    }
    if (n >= this.descriptions.length) return null;

    const range = 2 * n + 1;
    const description = this.descriptions[n]!;
    // the number of states is based on the length of the word and n
    const numStates = description.size();

    const a = new Automaton();
    let lastState: number;
    if (prefix != null) {
      // Insert prefix
      lastState = a.createState();
      for (let i = 0; i < prefix.length; ) {
        const state = a.createState();
        const cp = prefix.codePointAt(i)!;
        a.addTransition(lastState, state, cp, cp);
        lastState = state;
        i += cp >= 0x10000 ? 2 : 1;
      }
    } else {
      lastState = a.createState();
    }

    const stateOffset = lastState;
    a.setAccept(lastState, description.isAccept(0));

    // create all states, and mark as accept states if appropriate
    for (let i = 1; i < numStates; i++) {
      const state = a.createState();
      a.setAccept(state, description.isAccept(i));
    }

    // create transitions from state to state
    for (let k = 0; k < numStates; k++) {
      const xpos = description.getPosition(k);
      if (xpos < 0) continue;
      const end = xpos + Math.min(this.word.length - xpos, range);

      for (let x = 0; x < this.alphabet.length; x++) {
        const ch = this.alphabet[x];
        // get the characteristic vector at this position wrt ch
        const cvec = this.getVector(ch, xpos, end);
        const dest = description.transition(k, xpos, cvec);
        if (dest >= 0) a.addTransition(stateOffset + k, stateOffset + dest, ch);
      }
      // add transitions for all other chars in unicode
      // by definition, their characteristic vectors are always 0,
      // because they do not exist in the input string.
      const dest = description.transition(k, xpos, 0); // by definition
      if (dest >= 0) {
        for (let r = 0; r < this.numRanges; r++) {
          a.addTransition(stateOffset + k, stateOffset + dest, this.rangeLower[r], this.rangeUpper[r]);
        }
      }
    }

    a.finishState();
    return a;
  }

  /** Get the characteristic vector X(x, V) where V is substring(pos, end) */
  getVector(x: number, pos: number, end: number): number {
    let vector = 0;
    for (let i = pos; i < end; i++) {
      vector <<= 1;
      if (this.word[i] === x) vector |= 1;
    }
    return vector;
  }
}
