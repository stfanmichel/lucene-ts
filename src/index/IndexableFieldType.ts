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

// Port of org.apache.lucene.index.IndexableFieldType (Lucene 5.2.1).

import type { DocValuesType } from "./DocValuesType.js";
import type { IndexOptions } from "./IndexOptions.js";

/**
 * Describes the properties of a field.
 * @lucene.experimental
 */
export interface IndexableFieldType {
  /** True if the field's value should be stored */
  stored(): boolean;

  /**
   * True if this field's value should be analyzed by the {@link Analyzer}.
   * <p>This has no effect if {@link indexOptions} returns IndexOptions.NONE.</p>
   */
  tokenized(): boolean;

  /** True if this field's indexed form should be also stored into term vectors. */
  storeTermVectors(): boolean;

  /** True if this field's token character offsets should also be stored into term vectors. */
  storeTermVectorOffsets(): boolean;

  /** True if this field's token positions should also be stored into the term vectors. */
  storeTermVectorPositions(): boolean;

  /** True if this field's token payloads should also be stored into the term vectors. */
  storeTermVectorPayloads(): boolean;

  /** True if normalization values should be omitted for this field. */
  omitNorms(): boolean;

  /** {@link IndexOptions}, describing what should be recorded into the inverted index */
  indexOptions(): IndexOptions;

  /** DocValues {@link DocValuesType}: how the field's value will be indexed into docValues. */
  docValuesType(): DocValuesType;
}
