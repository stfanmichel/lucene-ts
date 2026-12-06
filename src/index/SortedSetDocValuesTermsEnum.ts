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

// Port of org.apache.lucene.index.SortedSetDocValuesTermsEnum (Lucene 5.2.1). Ordinals are numbers, never beyond 2^53.

import { PostingsEnum } from "./PostingsEnum.js";
import type { Bits } from "../util/Bits.js";
import type { BytesRef } from "../util/BytesRef.js";
import { BytesRefBuilder } from "../util/BytesRefBuilder.js";
import { lassert } from "../util/assertions.js";
import { UnsupportedOperationException } from "../errors.js";
import { OrdTermState } from "./OrdTermState.js";
import type { SortedSetDocValues } from "./SortedSetDocValues.js";
import type { TermState } from "./TermState.js";
import { TermsEnum, TermsEnumSeekStatus } from "./TermsEnum.js";

/** Implements a {@link TermsEnum} wrapping a provided {@link SortedSetDocValues}. */
export class SortedSetDocValuesTermsEnum extends TermsEnum {
  private readonly values: SortedSetDocValues;
  private currentOrd = -1;
  private readonly scratch: BytesRefBuilder;

  /** Creates a new TermsEnum over the provided values */
  constructor(values: SortedSetDocValues) {
    super();
    this.values = values;
    this.scratch = new BytesRefBuilder();
  }

  seekCeil(text: BytesRef): TermsEnumSeekStatus {
    const ord = this.values.lookupTerm(text);
    if (ord >= 0) {
      this.currentOrd = ord;
      this.scratch.copyBytes(text);
      return TermsEnumSeekStatus.FOUND;
    } else {
      this.currentOrd = -ord - 1;
      if (this.currentOrd === this.values.getValueCount()) {
        return TermsEnumSeekStatus.END;
      } else {
        // TODO: hmm can we avoid this "extra" lookup?:
        this.scratch.copyBytes(this.values.lookupOrd(this.currentOrd));
        return TermsEnumSeekStatus.NOT_FOUND;
      }
    }
  }

  protected override seekExactTerm(text: BytesRef): boolean {
    const ord = this.values.lookupTerm(text);
    if (ord >= 0) {
      this.currentOrd = ord;
      this.scratch.copyBytes(text);
      return true;
    } else {
      return false;
    }
  }

  protected seekExactOrd(ord: number): void {
    lassert(() => ord >= 0 && ord < this.values.getValueCount());
    this.currentOrd = ord;
    this.scratch.copyBytes(this.values.lookupOrd(this.currentOrd));
  }

  next(): BytesRef | null {
    this.currentOrd++;
    if (this.currentOrd >= this.values.getValueCount()) {
      return null;
    }
    this.scratch.copyBytes(this.values.lookupOrd(this.currentOrd));
    return this.scratch.get();
  }

  term(): BytesRef {
    return this.scratch.get();
  }

  ord(): number {
    return this.currentOrd;
  }

  docFreq(): number {
    throw new UnsupportedOperationException();
  }

  totalTermFreq(): number {
    return -1;
  }

  postings(_liveDocs: Bits | null, _reuse: PostingsEnum | null, _flags?: number): PostingsEnum | null {
    throw new UnsupportedOperationException();
  }

  protected override seekExactState(_term: BytesRef, state: TermState): void {
    lassert(() => state !== null && state instanceof OrdTermState);
    this.seekExactOrd((state as OrdTermState).ord);
  }

  override termState(): TermState {
    const state = new OrdTermState();
    state.ord = this.currentOrd;
    return state;
  }
}
