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

// Port of org.apache.lucene.index.RandomAccessOrds (Lucene 5.2.1). Ordinals are numbers.

import { SortedSetDocValues } from "./SortedSetDocValues.js";

/**
 * Extension of {@link SortedSetDocValues} that supports random access to the ordinals of a document.
 * Operations via this API are independent of the iteration API ({@link nextOrd}) and do not impact its state.
 * Codecs are recommended to implement this API for performance reasons.
 */
export abstract class RandomAccessOrds extends SortedSetDocValues {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {
    super();
  }

  /** Retrieve the ordinal for the current document (previously set by {@link setDocument} at the specified index. An index ranges from <code>0</code> to <code>cardinality()-1</code>. */
  abstract ordAt(index: number): number;

  /** Returns the cardinality for the current document (previously set by {@link setDocument}. */
  abstract cardinality(): number;
}
