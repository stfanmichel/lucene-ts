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

// Port of org.apache.lucene.index.IndexableField (Lucene 5.2.1).
//
// Deviation: java.io.Reader and the analysis types (Analyzer, TokenStream) are not ported yet (milestone M7);
// readerValue() and tokenStream() are typed with `unknown`.

import type { BytesRef } from "../util/BytesRef.js";
import type { JavaNumber } from "../util/JavaNumber.js";
import type { IndexableFieldType } from "./IndexableFieldType.js";

/**
 * Represents a single field for indexing. IndexWriter consumes Iterable&lt;IndexableField&gt; as a document.
 * @lucene.experimental
 */
export interface IndexableField {
  /** Field name */
  name(): string;

  /** {@link IndexableFieldType} describing the properties of this field. */
  fieldType(): IndexableFieldType;

  /** Field boost (you must pre-multiply in any doc boost). */
  boost(): number;

  /** Non-null if this field has a binary value */
  binaryValue(): BytesRef | null;

  /** Non-null if this field has a string value */
  stringValue(): string | null;

  /** Non-null if this field has a Reader value (java.io.Reader: not ported yet) */
  readerValue(): unknown | null;

  /** Non-null if this field has a numeric value (a boxed java.lang.Number, see util/JavaNumber.ts). */
  numericValue(): JavaNumber | null;

  /** Creates the TokenStream used for indexing this field (analysis is not ported yet: M7). */
  tokenStream(analyzer: unknown, reuse: unknown): unknown;
}
