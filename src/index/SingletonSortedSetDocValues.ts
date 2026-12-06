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

// Port of org.apache.lucene.index.SingletonSortedSetDocValues (Lucene 5.2.1). Ordinals are numbers.

import type { BytesRef } from "../util/BytesRef.js";
import { RandomAccessOrds } from "./RandomAccessOrds.js";
import type { SortedDocValues } from "./SortedDocValues.js";
import { SortedSetDocValues } from "./SortedSetDocValues.js";
import type { TermsEnum } from "./TermsEnum.js";

/**
 * Exposes multi-valued view over a single-valued instance.
 * <p>This can be used if you want to have one multi-valued implementation that works for single or multi-valued types.</p>
 */
export class SingletonSortedSetDocValues extends RandomAccessOrds {
  private readonly in_: SortedDocValues;
  private currentOrd = 0;
  private ord = 0;

  /** Creates a multi-valued view over the provided SortedDocValues */
  constructor(in_: SortedDocValues) {
    super();
    this.in_ = in_;
  }

  /** Return the wrapped {@link SortedDocValues} */
  getSortedDocValues(): SortedDocValues {
    return this.in_;
  }

  nextOrd(): number {
    const v = this.currentOrd;
    this.currentOrd = SortedSetDocValues.NO_MORE_ORDS;
    return v;
  }

  setDocument(docID: number): void {
    this.currentOrd = this.ord = this.in_.getOrd(docID);
  }

  lookupOrd(ord: number): BytesRef {
    // cast is ok: single-valued cannot exceed Integer.MAX_VALUE
    return this.in_.lookupOrd(ord);
  }

  getValueCount(): number {
    return this.in_.getValueCount();
  }

  override lookupTerm(key: BytesRef): number {
    return this.in_.lookupTerm(key);
  }

  ordAt(_index: number): number {
    return this.ord;
  }

  cardinality(): number {
    // (int) (ord >>> 63) ^ 1 : 0 for a missing value (negative ord), 1 otherwise
    return this.ord < 0 ? 0 : 1;
  }

  override termsEnum(): TermsEnum {
    return this.in_.termsEnum();
  }
}
