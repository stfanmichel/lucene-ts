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

// Port of org.apache.lucene.codecs.DocValuesProducer (Lucene 5.2.1).

import type { BinaryDocValues } from "../index/BinaryDocValues.js";
import type { FieldInfo } from "../index/FieldInfo.js";
import type { NumericDocValues } from "../index/NumericDocValues.js";
import type { SortedDocValues } from "../index/SortedDocValues.js";
import type { SortedNumericDocValues } from "../index/SortedNumericDocValues.js";
import type { SortedSetDocValues } from "../index/SortedSetDocValues.js";
import type { Closeable } from "../io/Closeable.js";
import type { Accountable } from "../util/Accountable.js";
import type { Bits } from "../util/Bits.js";

/** Abstract API that produces numeric, binary, sorted, sortedset, and sortednumeric docvalues. @lucene.experimental */
export abstract class DocValuesProducer implements Closeable, Accountable {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Returns {@link NumericDocValues} for this field. */
  abstract getNumeric(field: FieldInfo): NumericDocValues;

  /** Returns {@link BinaryDocValues} for this field. */
  abstract getBinary(field: FieldInfo): BinaryDocValues;

  /** Returns {@link SortedDocValues} for this field. */
  abstract getSorted(field: FieldInfo): SortedDocValues;

  /** Returns {@link SortedNumericDocValues} for this field. */
  abstract getSortedNumeric(field: FieldInfo): SortedNumericDocValues;

  /** Returns {@link SortedSetDocValues} for this field. */
  abstract getSortedSet(field: FieldInfo): SortedSetDocValues;

  /** Returns a {@link Bits} at the size of <code>reader.maxDoc()</code>, with turned on bits for each docid that does have a value for this field. */
  abstract getDocsWithField(field: FieldInfo): Bits;

  /** Checks consistency of this producer. @lucene.internal */
  abstract checkIntegrity(): void;

  /** Returns an instance optimized for merging. @lucene.internal */
  getMergeInstance(): DocValuesProducer {
    return this;
  }

  abstract close(): void;
  abstract ramBytesUsed(): number;
  abstract getChildResources(): readonly Accountable[];
}
