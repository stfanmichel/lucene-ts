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

// Port of org.apache.lucene.index.MultiTerms (Lucene 5.2.1).
// Deviation: intersect(CompiledAutomaton, BytesRef) forwards to the sub-terms (which throw until util.automaton is ported).

import type { BytesRef } from "../util/BytesRef.js";
import { lassert } from "../util/assertions.js";
import { MultiTermsEnum, TermsEnumIndex } from "./MultiTermsEnum.js";
import type { ReaderSlice } from "./ReaderSlice.js";
import { Terms } from "./Terms.js";
import { TermsEnum } from "./TermsEnum.js";

/**
 * Exposes flex API, merged from flex API of sub-segments.
 * @lucene.experimental
 */
export class MultiTerms extends Terms {
  private readonly subs: readonly Terms[];
  private readonly subSlices: readonly ReaderSlice[];
  private readonly hasFreqs_: boolean;
  private readonly hasOffsets_: boolean;
  private readonly hasPositions_: boolean;
  private readonly hasPayloads_: boolean;

  /** Sole constructor. @param subs The {@link Terms} instances of all sub-readers. @param subSlices A parallel array (matching {@code subs}) describing the sub-reader slices. */
  constructor(subs: readonly Terms[], subSlices: readonly ReaderSlice[]) {
    super();
    this.subs = subs;
    this.subSlices = subSlices;

    lassert(() => subs.length > 0, () => "inefficient: don't use MultiTerms over one sub");
    let _hasFreqs = true;
    let _hasOffsets = true;
    let _hasPositions = true;
    let _hasPayloads = false;
    for (let i = 0; i < subs.length; i++) {
      _hasFreqs = _hasFreqs && subs[i].hasFreqs();
      _hasOffsets = _hasOffsets && subs[i].hasOffsets();
      _hasPositions = _hasPositions && subs[i].hasPositions();
      _hasPayloads = _hasPayloads || subs[i].hasPayloads();
    }

    this.hasFreqs_ = _hasFreqs;
    this.hasOffsets_ = _hasOffsets;
    this.hasPositions_ = _hasPositions;
    this.hasPayloads_ = this.hasPositions_ && _hasPayloads; // if all subs have pos, and at least one has payloads.
  }

  /** Returns the sub-reader {@link Terms} in use. */
  getSubTerms(): readonly Terms[] {
    return this.subs;
  }

  /** Returns the slices of the sub-readers. */
  getSubSlices(): readonly ReaderSlice[] {
    return this.subSlices;
  }

  override intersect(compiled: unknown, startTerm: BytesRef | null): TermsEnum {
    const termsEnums: TermsEnumIndex[] = [];
    for (let i = 0; i < this.subs.length; i++) {
      const termsEnum = this.subs[i].intersect(compiled, startTerm);
      if (termsEnum !== null) {
        termsEnums.push(new TermsEnumIndex(termsEnum, i));
      }
    }

    if (termsEnums.length > 0) {
      return new MultiTermsEnum(this.subSlices).reset(termsEnums);
    } else {
      return TermsEnum.EMPTY;
    }
  }

  override getMin(): BytesRef | null {
    let minTerm: BytesRef | null = null;
    for (const terms of this.subs) {
      const term = terms.getMin();
      if (minTerm === null || term!.compareTo(minTerm) < 0) {
        minTerm = term;
      }
    }

    return minTerm;
  }

  override getMax(): BytesRef | null {
    let maxTerm: BytesRef | null = null;
    for (const terms of this.subs) {
      const term = terms.getMax();
      if (maxTerm === null || term!.compareTo(maxTerm) > 0) {
        maxTerm = term;
      }
    }

    return maxTerm;
  }

  iterator(): TermsEnum {
    const termsEnums: TermsEnumIndex[] = [];
    for (let i = 0; i < this.subs.length; i++) {
      const termsEnum = this.subs[i].iterator();
      if (termsEnum !== null) {
        termsEnums.push(new TermsEnumIndex(termsEnum, i));
      }
    }

    if (termsEnums.length > 0) {
      return new MultiTermsEnum(this.subSlices).reset(termsEnums);
    } else {
      return TermsEnum.EMPTY;
    }
  }

  size(): number {
    return -1;
  }

  getSumTotalTermFreq(): number {
    let sum = 0;
    for (const terms of this.subs) {
      const v = terms.getSumTotalTermFreq();
      if (v === -1) {
        return -1;
      }
      sum += v;
    }
    return sum;
  }

  getSumDocFreq(): number {
    let sum = 0;
    for (const terms of this.subs) {
      const v = terms.getSumDocFreq();
      if (v === -1) {
        return -1;
      }
      sum += v;
    }
    return sum;
  }

  getDocCount(): number {
    let sum = 0;
    for (const terms of this.subs) {
      const v = terms.getDocCount();
      if (v === -1) {
        return -1;
      }
      sum += v;
    }
    return sum;
  }

  hasFreqs(): boolean {
    return this.hasFreqs_;
  }

  hasOffsets(): boolean {
    return this.hasOffsets_;
  }

  hasPositions(): boolean {
    return this.hasPositions_;
  }

  hasPayloads(): boolean {
    return this.hasPayloads_;
  }
}
