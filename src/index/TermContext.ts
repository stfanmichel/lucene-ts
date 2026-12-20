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

// Port of org.apache.lucene.index.TermContext (Lucene 5.2.1). Java long totalTermFreq is a number.

import { NullPointerException } from "../errors.js";
import type { BytesRef } from "../util/BytesRef.js";
import { lassert } from "../util/assertions.js";
import type { IndexReaderContext } from "./IndexReaderContext.js";
import type { Term } from "./Term.js";
import type { TermState } from "./TermState.js";

/**
 * Maintains a {@link IndexReader} {@link TermState} view over {@link IndexReader} instances containing a single term.
 * The {@link TermContext} doesn't track if the given {@link TermState} objects are valid, neither if the {@link TermState}
 * instances refer to the same terms in the associated readers.
 * @lucene.experimental
 */
export class TermContext {
  /** Holds the {@link IndexReaderContext} of the top-level {@link IndexReader}, used internally only for asserting. */
  readonly topReaderContext: IndexReaderContext;
  private readonly states: Array<TermState | null>;
  private docFreq_: number;
  private totalTermFreq_: number;

  /** Creates an empty {@link TermContext} from a {@link IndexReaderContext} */
  constructor(context: IndexReaderContext);
  /** Expert: Creates a {@link TermContext} with an initial {@link TermState}, {@link IndexReader} pair. */
  constructor(context: IndexReaderContext, state: TermState, ord: number, docFreq: number, totalTermFreq: number);
  constructor(context: IndexReaderContext, state?: TermState, ord?: number, docFreq?: number, totalTermFreq?: number) {
    lassert(() => context !== null && context !== undefined && context.isTopLevel);
    this.topReaderContext = context;
    this.docFreq_ = 0;
    this.totalTermFreq_ = 0;
    const len = context.leaves() === null ? 1 : context.leaves().length;
    this.states = new Array<TermState | null>(len).fill(null);
    if (state !== undefined) {
      this.register(state, ord!, docFreq!, totalTermFreq!);
    }
  }

  /**
   * Creates a {@link TermContext} with an initial {@link TermState}, {@link IndexReader} pair.
   * Convenience: see also {@link #build}. */
  static build(context: IndexReaderContext, term: Term): TermContext {
    lassert(() => context !== null && context.isTopLevel);
    const field = term.field();
    const bytes: BytesRef = term.bytes();
    const perReaderTermState = new TermContext(context);
    for (const ctx of context.leaves()) {
      const terms = ctx.reader().terms(field);
      if (terms !== null) {
        const termsEnum = terms.iterator();
        if (termsEnum.seekExact(bytes)) {
          const termState = termsEnum.termState();
          perReaderTermState.register(termState, ctx.ord, termsEnum.docFreq(), termsEnum.totalTermFreq());
        }
      }
    }
    return perReaderTermState;
  }

  /** Clears the {@link TermContext} internal state and removes all registered {@link TermState}s */
  clear(): void {
    this.docFreq_ = 0;
    this.totalTermFreq_ = 0;
    this.states.fill(null);
  }

  /** Registers and associates a {@link TermState} with an leaf ordinal. The leaf ordinal should be derived from a {@link IndexReaderContext}'s leaf ord. On the contrary to {@link #register(TermState, int)} this method also accumulates the document frequency and total term frequency. */
  register(state: TermState, ord: number, docFreq: number, totalTermFreq: number): void;
  /** Expert: Registers and associates a {@link TermState} with an leaf ordinal. */
  register(state: TermState, ord: number): void;
  register(state: TermState, ord: number, docFreq?: number, totalTermFreq?: number): void {
    lassert(() => state !== null && state !== undefined, () => "state must not be null");
    lassert(() => ord >= 0 && ord < this.states.length);
    lassert(() => this.states[ord] === null, () => "state for ord: " + ord + " already registered");
    this.states[ord] = state;
    if (docFreq !== undefined) {
      this.accumulateStatistics(docFreq, totalTermFreq!);
    }
  }

  /** Expert: Accumulate term statistics. */
  accumulateStatistics(docFreq: number, totalTermFreq: number): void {
    this.docFreq_ += docFreq;
    if (this.totalTermFreq_ >= 0 && totalTermFreq >= 0) this.totalTermFreq_ += totalTermFreq;
    else this.totalTermFreq_ = -1;
  }

  /** Returns the {@link TermState} for a leaf reader's ordinal or <code>null</code> if no {@link TermState} for the ordinal was registered. */
  get(ord: number): TermState | null {
    lassert(() => ord >= 0 && ord < this.states.length);
    return this.states[ord]!;
  }

  /** Returns the accumulated document frequency of all {@link TermState} instances passed to {@link #register(TermState, int, int, long)}. */
  docFreq(): number {
    return this.docFreq_;
  }

  /** Returns the accumulated term frequency of all {@link TermState} instances passed to {@link #register(TermState, int, int, long)}. */
  totalTermFreq(): number {
    return this.totalTermFreq_;
  }

  /** Returns true if all terms stored in this {@link TermContext} are {@link TermState#isRealTerm real}; otherwise false */
  hasOnlyRealTerms(): boolean {
    for (const termState of this.states) {
      if (termState !== null && termState.isRealTerm() === false) {
        return false;
      }
    }
    return true;
  }

  toString(): string {
    let sb = "TermContext\n";
    for (const termState of this.states) {
      if (termState === null) throw new NullPointerException(); // Java: termState.toString() on a missing state
      sb += "  state=";
      sb += termState.toString();
      sb += "\n";
    }
    return sb;
  }
}
