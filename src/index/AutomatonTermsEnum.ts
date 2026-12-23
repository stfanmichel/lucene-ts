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

// Port of org.apache.lucene.index.AutomatonTermsEnum (Lucene 5.2.1).

import { BytesRef } from "../util/BytesRef.js";
import { BytesRefBuilder } from "../util/BytesRefBuilder.js";
import { IntsRefBuilder } from "../util/IntsRefBuilder.js";
import { lassert } from "../util/assertions.js";
import { StringHelper } from "../util/StringHelper.js";
import type { Automaton } from "../util/automaton/Automaton.js";
import type { ByteRunAutomaton } from "../util/automaton/ByteRunAutomaton.js";
import type { CompiledAutomaton } from "../util/automaton/CompiledAutomaton.js";
import { Transition } from "../util/automaton/Transition.js";
import { AcceptStatus, FilteredTermsEnum } from "./FilteredTermsEnum.js";
import type { TermsEnum } from "./TermsEnum.js";

/**
 * A FilteredTermsEnum that enumerates terms based upon what is accepted by a DFA.
 * <p>The algorithm is such: As long as matches are successful, keep reading sequentially. When a match fails, skip to the next string in lexicographic order that does not enter a reject state.
 * @lucene.experimental
 */
export class AutomatonTermsEnum extends FilteredTermsEnum {
  // a tableized array-based form of the DFA
  private readonly runAutomaton: ByteRunAutomaton;
  // common suffix of the automaton
  private readonly commonSuffixRef: BytesRef | null;
  // true if the automaton accepts a finite language
  private readonly finite: boolean;
  // array of sorted transitions for each state, indexed by state number
  private readonly automaton: Automaton;
  // for path tracking: each long records gen when we last visited the state; we use gens to avoid having to clear
  private readonly visited: Float64Array;
  private curGen = 0;
  // the reference used for seeking forwards through the term dictionary
  private readonly seekBytesRef = new BytesRefBuilder();
  // true if we are enumerating an infinite portion of the DFA. in this case it is faster to drive the query based on the terms dictionary.
  // when this is true, linearUpperBound indicate the end of range of terms where we should simply do sequential reads instead.
  private linear = false;
  private readonly linearUpperBound = new BytesRef(10);

  /** Construct an enumerator based upon an automaton, enumerating the specified field, working on a supplied TermsEnum */
  constructor(tenum: TermsEnum, compiled: CompiledAutomaton) {
    super(tenum);
    this.finite = compiled.finite!;
    this.runAutomaton = compiled.runAutomaton!;
    lassert(() => this.runAutomaton !== null);
    this.commonSuffixRef = compiled.commonSuffixRef;
    this.automaton = compiled.automaton!;

    // used for path tracking, where each bit is a numbered state.
    this.visited = new Float64Array(this.runAutomaton.getSize());
  }

  /** Returns true if the term matches the automaton. Also stashes away the term to assist with smart enumeration. */
  protected accept(term: BytesRef): AcceptStatus {
    if (this.commonSuffixRef === null || StringHelper.endsWith(term, this.commonSuffixRef)) {
      if (this.runAutomaton.run(term.bytes, term.offset, term.length)) return this.linear ? AcceptStatus.YES : AcceptStatus.YES_AND_SEEK;
      else return this.linear && term.compareTo(this.linearUpperBound) < 0 ? AcceptStatus.NO : AcceptStatus.NO_AND_SEEK;
    } else {
      return this.linear && term.compareTo(this.linearUpperBound) < 0 ? AcceptStatus.NO : AcceptStatus.NO_AND_SEEK;
    }
  }

  protected override nextSeekTerm(term: BytesRef | null): BytesRef | null {
    // System.out.println("ATE.nextSeekTerm term=" + term);
    if (term === null) {
      lassert(() => this.seekBytesRef.length() === 0);
      // return the empty term, as its valid
      if (this.runAutomaton.isAccept(this.runAutomaton.getInitialState())) {
        return this.seekBytesRef.get();
      }
    } else {
      this.seekBytesRef.copyBytes(term);
    }

    // seek to the next possible string;
    if (this.nextString()) {
      return this.seekBytesRef.get(); // reposition
    } else {
      return null; // no more possible strings can match
    }
  }

  private readonly transition = new Transition();

  /** Sets the enum to operate in linear fashion, as we have found a looping transition at position: we set an upper bound and act like a TermRangeQuery for this portion of the term space. */
  private setLinear(position: number): void {
    lassert(() => this.linear === false);

    let state = this.runAutomaton.getInitialState();
    lassert(() => state === 0);
    let maxInterval = 0xff;
    for (let i = 0; i < position; i++) {
      state = this.runAutomaton.step(state, this.seekBytesRef.byteAt(i) & 0xff);
      lassert(() => state >= 0, () => "state=" + state);
    }
    const numTransitions = this.automaton.getNumTransitions(state);
    this.automaton.initTransition(state, this.transition);
    for (let i = 0; i < numTransitions; i++) {
      this.automaton.getNextTransition(this.transition);
      if (this.transition.min <= (this.seekBytesRef.byteAt(position) & 0xff) && (this.seekBytesRef.byteAt(position) & 0xff) <= this.transition.max) {
        maxInterval = this.transition.max;
        break;
      }
    }
    // 0xff terms don't get the optimization... not worth the trouble.
    if (maxInterval !== 0xff) maxInterval++;
    const length = position + 1; /* position + maxTransition */
    if (this.linearUpperBound.bytes.length < length) this.linearUpperBound.bytes = new Uint8Array(length);
    this.linearUpperBound.bytes.set(this.seekBytesRef.bytes().subarray(0, position), 0);
    this.linearUpperBound.bytes[position] = maxInterval;
    this.linearUpperBound.length = length;

    this.linear = true;
  }

  private readonly savedStates = new IntsRefBuilder();

  /** Increments the byte buffer to the next String in binary order after s that will not put the machine into a reject state. If such a string does not exist, returns false. The correctness of this method depends upon the automaton being deterministic, and having no transitions to dead states. */
  private nextString(): boolean {
    let state: number;
    let pos = 0;
    this.savedStates.grow(this.seekBytesRef.length() + 1);
    this.savedStates.setIntAt(0, this.runAutomaton.getInitialState());

    while (true) {
      this.curGen++;
      this.linear = false;
      // walk the automaton until a character is rejected.
      for (state = this.savedStates.intAt(pos); pos < this.seekBytesRef.length(); pos++) {
        this.visited[state] = this.curGen;
        const nextState = this.runAutomaton.step(state, this.seekBytesRef.byteAt(pos) & 0xff);
        if (nextState === -1) break;
        this.savedStates.setIntAt(pos + 1, nextState);
        // we found a loop, record it for faster enumeration
        if (!this.finite && !this.linear && this.visited[nextState] === this.curGen) {
          this.setLinear(pos);
        }
        state = nextState;
      }

      // take the useful portion, and the last non-reject state, and attempt to append characters that will match.
      if (this.nextStringAt(state, pos)) {
        return true;
      } else {
        /* no more characters that will match. */
        // System.out.println("  no more characters will match");
        /* since this is not the first time we've seen this state, there is no need to backtrack this far: ... */
        if ((pos = this.backtrack(pos)) < 0) /* no more possible strings can match */ return false;

        const newState = this.runAutomaton.step(this.savedStates.intAt(pos), this.seekBytesRef.byteAt(pos) & 0xff);
        if (newState >= 0 && this.runAutomaton.isAccept(newState))
          /* String is good to go as-is */
          return true;
        /* else advance further */
        // TODO: paranoia? if we backtrack thru an infinite DFA, the loop detection is important! for now, restart from scratch for all infinite DFAs
        if (!this.finite) pos = 0;
      }
    }
  }

  /** Attempts to find the next string matching the automaton, starting from state at position. Returns false if there is none. */
  private nextStringAt(state: number, position: number): boolean {
    /* the next character is 0 by default; if the current term is longer than position, then c is that char + 1 */
    let c = 0;
    if (position < this.seekBytesRef.length()) {
      c = this.seekBytesRef.byteAt(position) & 0xff;
      // if the next byte is 0xff and is not part of the useful portion, then by definition it puts us in a reject state, and therefore this path is dead. there cannot be any higher transitions. backtrack.
      if (c++ === 0xff) return false;
    }

    this.seekBytesRef.setLength(position);
    this.visited[state] = this.curGen;

    const numTransitions = this.automaton.getNumTransitions(state);
    this.automaton.initTransition(state, this.transition);
    // find the minimal path (lexicographic order) that is >= c

    for (let i = 0; i < numTransitions; i++) {
      this.automaton.getNextTransition(this.transition);
      if (this.transition.max >= c) {
        const nextChar = Math.max(c, this.transition.min);
        // append either the next sequential char, or the minimum transition
        this.seekBytesRef.grow(this.seekBytesRef.length() + 1);
        this.seekBytesRef.append(nextChar);
        state = this.transition.dest;
        /* as long as is possible, continue down the minimal path in lexicographic order. if a loop or accept state is encountered, stop. */
        while (this.visited[state] !== this.curGen && !this.runAutomaton.isAccept(state)) {
          this.visited[state] = this.curGen;
          /* Note: we work with a DFA with no transitions to dead states. so the below is ok, if it is not an accept state, then there MUST be at least one transition. */
          this.automaton.initTransition(state, this.transition);
          this.automaton.getNextTransition(this.transition);
          state = this.transition.dest;

          // append the minimum transition
          this.seekBytesRef.grow(this.seekBytesRef.length() + 1);
          this.seekBytesRef.append(this.transition.min);

          // we found a loop, record it for faster enumeration
          if (!this.finite && !this.linear && this.visited[state] === this.curGen) {
            this.setLinear(this.seekBytesRef.length() - 1);
          }
        }
        return true;
      }
    }
    return false;
  }

  /** Attempts to backtrack thru the string after encountering a dead end at some given position. Returns false if no more possible strings can match. */
  private backtrack(position: number): number {
    while (position-- > 0) {
      let nextChar = this.seekBytesRef.byteAt(position) & 0xff;
      // if a character is 0xff it's a dead-end too, because there is no higher character in binary sort order.
      if (nextChar++ !== 0xff) {
        this.seekBytesRef.setByteAt(position, nextChar);
        this.seekBytesRef.setLength(position + 1);
        return position;
      }
    }
    return -1; /* all path items are 0xff: we have no more possible strings */
  }
}
