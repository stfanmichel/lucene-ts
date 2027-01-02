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

// Port of org.apache.lucene.document.TextField (Lucene 5.2.1).
// Deviation: the Reader / TokenStream constructors are folded into the single constructor (value: string | Reader | TokenStream, store?).

import type { TokenStream } from "../analysis/TokenStream.js";
import type { Reader } from "../io/Reader.js";
import { IndexOptions } from "../index/IndexOptions.js";
import { Field, FieldStore } from "./Field.js";
import { FieldType } from "./FieldType.js";

/** A field that is indexed and tokenized, without term vectors. For example this would be used on a 'body' field. */
export class TextField extends Field {
  /** Indexed, tokenized, not stored. */
  static readonly TYPE_NOT_STORED: FieldType = new FieldType();

  /** Indexed, tokenized, stored. */
  static readonly TYPE_STORED: FieldType = new FieldType();

  static {
    TextField.TYPE_NOT_STORED.setIndexOptions(IndexOptions.DOCS_AND_FREQS_AND_POSITIONS);
    TextField.TYPE_NOT_STORED.setTokenized(true);
    TextField.TYPE_NOT_STORED.freeze();

    TextField.TYPE_STORED.setIndexOptions(IndexOptions.DOCS_AND_FREQS_AND_POSITIONS);
    TextField.TYPE_STORED.setTokenized(true);
    TextField.TYPE_STORED.setStored(true);
    TextField.TYPE_STORED.freeze();
  }

  /** Creates a new un-stored TextField with Reader value, or with a TokenStream value, or a TextField with String value. */
  constructor(name: string, value: Reader | TokenStream);
  constructor(name: string, value: string, store: FieldStore);
  constructor(name: string, value: string | Reader | TokenStream, store?: FieldStore) {
    super(name, value, store === FieldStore.YES ? TextField.TYPE_STORED : TextField.TYPE_NOT_STORED);
  }
}
