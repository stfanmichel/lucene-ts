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

// Port of org.apache.lucene.index.SingletonSortedNumericDocValues (Lucene 5.2.1). Java long values are bigints.

import { Bits } from "../util/Bits.js";
import type { NumericDocValues } from "./NumericDocValues.js";
import { SortedNumericDocValues } from "./SortedNumericDocValues.js";

/**
 * Exposes multi-valued view over a single-valued instance.
 * <p>This can be used if you want to have one multi-valued implementation that works for single or multi-valued types.</p>
 */
export class SingletonSortedNumericDocValues extends SortedNumericDocValues {
  private readonly in_: NumericDocValues;
  private readonly docsWithField: Bits | null;
  private value = 0n;
  private count_ = 0;

  /** Creates a multi-valued view over the provided NumericDocValues */
  constructor(in_: NumericDocValues, docsWithField: Bits | null) {
    super();
    this.in_ = in_;
    this.docsWithField = docsWithField instanceof Bits.MatchAllBits ? null : docsWithField;
  }

  /** Return the wrapped {@link NumericDocValues} */
  getNumericDocValues(): NumericDocValues {
    return this.in_;
  }

  /** Return the wrapped {@link Bits} docsWithField */
  getDocsWithField(): Bits | null {
    return this.docsWithField;
  }

  setDocument(doc: number): void {
    this.value = this.in_.get(doc);
    if (this.docsWithField !== null && this.value === 0n && this.docsWithField.get(doc) === false) {
      this.count_ = 0;
    } else {
      this.count_ = 1;
    }
  }

  valueAt(_index: number): bigint {
    return this.value;
  }

  count(): number {
    return this.count_;
  }
}
