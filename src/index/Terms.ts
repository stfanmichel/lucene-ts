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

// Port of org.apache.lucene.index.Terms (Lucene 5.2.1).
// Deviations: sizes/sums are numbers (they never exceed 2^53).

import { IllegalArgumentException, UnsupportedOperationException } from "../errors.js";
import { BytesRef } from "../util/BytesRef.js";
import { BytesRefBuilder } from "../util/BytesRefBuilder.js";
import { AUTOMATON_TYPE, type CompiledAutomaton } from "../util/automaton/CompiledAutomaton.js";
import { AutomatonTermsEnum } from "./AutomatonTermsEnum.js";
import { TermsEnum, TermsEnumSeekStatus } from "./TermsEnum.js";

/**
 * Access to the terms in a specific field. See {@link Fields}.
 * @lucene.experimental
 */
export abstract class Terms {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Returns an iterator that will step through all terms. This method will not return null. */
  abstract iterator(): TermsEnum;

  /**
   * Returns a TermsEnum that iterates over all terms and documents that are accepted by the provided
   * CompiledAutomaton. NOT PORTED YET (util.automaton).
   */
  intersect(compiled: CompiledAutomaton, startTerm: BytesRef | null): TermsEnum {
    // TODO: eventually we could support seekCeil/Exact on the returned enum, instead of only being able to seek at the start
    const termsEnum = this.iterator();
    if (compiled.type !== AUTOMATON_TYPE.NORMAL) {
      throw new IllegalArgumentException("please use CompiledAutomaton.getTermsEnum instead");
    }
    if (startTerm === null) {
      return new AutomatonTermsEnum(termsEnum, compiled);
    } else {
      return new (class extends AutomatonTermsEnum {
        protected override nextSeekTerm(term: BytesRef | null): BytesRef | null {
          if (term === null) {
            term = startTerm;
          }
          return super.nextSeekTerm(term);
        }
      })(termsEnum, compiled);
    }
  }

  /** Returns the number of terms for this field, or -1 if this measure isn't stored by the codec. */
  abstract size(): number;

  /** Returns the sum of {@link TermsEnum.totalTermFreq} for all terms in this field, or -1 if this measure isn't stored by the codec. */
  abstract getSumTotalTermFreq(): number;

  /** Returns the sum of {@link TermsEnum.docFreq} for all terms in this field, or -1 if this measure isn't stored by the codec. */
  abstract getSumDocFreq(): number;

  /** Returns the number of documents that have at least one term for this field, or -1 if this measure isn't stored by the codec. */
  abstract getDocCount(): number;

  /** Returns true if documents in this field store per-document term frequency ({@link PostingsEnum.freq}). */
  abstract hasFreqs(): boolean;

  /** Returns true if documents in this field store offsets. */
  abstract hasOffsets(): boolean;

  /** Returns true if documents in this field store positions. */
  abstract hasPositions(): boolean;

  /** Returns true if documents in this field store payloads. */
  abstract hasPayloads(): boolean;

  /** Zero-length array of {@link Terms}. */
  static readonly EMPTY_ARRAY: Terms[] = [];

  /** Returns the smallest term (in lexicographic order) in the field. Note that, just like other term measures, this measure does not take deleted documents into account. */
  getMin(): BytesRef | null {
    return this.iterator().next();
  }

  /**
   * Returns the largest term (in lexicographic order) in the field. Note that, just like other term measures, this
   * measure does not take deleted documents into account. This can return null when there are no terms.
   */
  getMax(): BytesRef | null {
    const size = this.size();
    if (size === 0) {
      // empty: only possible from a FilteredTermsEnum...
      return null;
    } else if (size >= 0) {
      // try to seek-by-ord
      try {
        const iterator = this.iterator();
        iterator.seekExact(size - 1);
        return iterator.term();
      } catch (e) {
        if (!(e instanceof UnsupportedOperationException)) throw e;
        // ok
      }
    }

    // otherwise: binary search
    const iterator = this.iterator();
    const v = iterator.next();
    if (v === null) {
      // empty: only possible from a FilteredTermsEnum...
      return v;
    }

    const scratch = new BytesRefBuilder();
    scratch.append(0);

    // Iterates over digits:
    for (;;) {
      let low = 0;
      let high = 256;

      // Binary search current digit to find the highest digit before END:
      while (low !== high) {
        const mid = (low + high) >>> 1;
        scratch.setByteAt(scratch.length() - 1, mid);

        if (iterator.seekCeil(scratch.get()) === TermsEnumSeekStatus.END) {
          // Scratch was too high
          if (mid === 0) {
            scratch.setLength(scratch.length() - 1);
            return scratch.get();
          }
          high = mid;
        } else {
          // Scratch was too low; there is at least one term still after it:
          if (low === mid) {
            break;
          }
          low = mid;
        }
      }

      // Recurse to next digit:
      scratch.setLength(scratch.length() + 1);
      scratch.grow(scratch.length());
    }
  }

  /** Expert: returns additional information about this Terms instance for debugging purposes. */
  getStats(): unknown {
    let sb = "";
    sb += "impl=" + this.constructor.name;
    sb += ",size=" + this.size();
    sb += ",docCount=" + this.getDocCount();
    sb += ",sumTotalTermFreq=" + this.getSumTotalTermFreq();
    sb += ",sumDocFreq=" + this.getSumDocFreq();
    return sb;
  }
}
