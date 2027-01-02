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

import type { Analyzer } from "../analysis/Analyzer.js";
import type { TokenStream } from "../analysis/TokenStream.js";
import type { Reader } from "../io/Reader.js";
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

  /** Non-null if this field has a Reader value */
  readerValue(): Reader | null;

  /** Non-null if this field has a numeric value (a boxed java.lang.Number, see util/JavaNumber.ts). */
  numericValue(): JavaNumber | null;

  /** Creates the TokenStream used for indexing this field . */
  tokenStream(analyzer: Analyzer, reuse: TokenStream | null): TokenStream | null;
}
