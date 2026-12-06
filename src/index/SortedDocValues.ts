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

// Port of org.apache.lucene.index.SortedDocValues (Lucene 5.2.1).

import { BytesRef } from "../util/BytesRef.js";
import { BinaryDocValues } from "./BinaryDocValues.js";
import { SortedDocValuesTermsEnum } from "./SortedDocValuesTermsEnum.js";
import type { TermsEnum } from "./TermsEnum.js";

/**
 * A per-document byte[] with presorted values. Per-Document values in a SortedDocValues are deduplicated, dereferenced,
 * and sorted into a dictionary of unique values. A pointer to the dictionary value (ordinal) can be retrieved for each
 * document. Ordinals are dense and in increasing sorted order.
 */
export abstract class SortedDocValues extends BinaryDocValues {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {
    super();
  }

  /** Returns the ordinal for the specified docID, or -1 if the document has no value. */
  abstract getOrd(docID: number): number;

  /** Retrieves the value for the specified ordinal. The returned {@link BytesRef} may be re-used across calls. */
  abstract lookupOrd(ord: number): BytesRef;

  /** Returns the number of unique values. */
  abstract getValueCount(): number;

  private readonly empty = new BytesRef();

  get(docID: number): BytesRef {
    const ord = this.getOrd(docID);
    if (ord === -1) {
      return this.empty;
    } else {
      return this.lookupOrd(ord);
    }
  }

  /** If {@code key} exists, returns its ordinal, else returns {@code -insertionPoint-1}, like {@code Arrays.binarySearch}. */
  lookupTerm(key: BytesRef): number {
    let low = 0;
    let high = this.getValueCount() - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const term = this.lookupOrd(mid);
      const cmp = term.compareTo(key);
      if (cmp < 0) {
        low = mid + 1;
      } else if (cmp > 0) {
        high = mid - 1;
      } else {
        return mid; // key found
      }
    }
    return -(low + 1); // key not found.
  }

  /** Returns a {@link TermsEnum} over the values. The enum supports {@link TermsEnum.ord} and {@link TermsEnum.seekExact}. */
  termsEnum(): TermsEnum {
    return new SortedDocValuesTermsEnum(this);
  }
}
