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

// Port of org.apache.lucene.document.StringField (Lucene 5.2.1).

import { IndexOptions } from "../index/IndexOptions.js";
import type { BytesRef } from "../util/BytesRef.js";
import { Field, FieldStore } from "./Field.js";
import { FieldType } from "./FieldType.js";

/** A field that is indexed but not tokenized: the entire String value is indexed as a single token. */
export class StringField extends Field {
  /** Indexed, not tokenized, omits norms, indexes DOCS_ONLY, not stored. */
  static readonly TYPE_NOT_STORED: FieldType = new FieldType();

  /** Indexed, not tokenized, omits norms, indexes DOCS_ONLY, stored */
  static readonly TYPE_STORED: FieldType = new FieldType();

  static {
    StringField.TYPE_NOT_STORED.setOmitNorms(true);
    StringField.TYPE_NOT_STORED.setIndexOptions(IndexOptions.DOCS);
    StringField.TYPE_NOT_STORED.setTokenized(false);
    StringField.TYPE_NOT_STORED.freeze();

    StringField.TYPE_STORED.setOmitNorms(true);
    StringField.TYPE_STORED.setIndexOptions(IndexOptions.DOCS);
    StringField.TYPE_STORED.setStored(true);
    StringField.TYPE_STORED.setTokenized(false);
    StringField.TYPE_STORED.freeze();
  }

  /** Creates a new StringField (String or BytesRef value). */
  constructor(name: string, value: string | BytesRef, stored: FieldStore) {
    super(name, value, stored === FieldStore.YES ? StringField.TYPE_STORED : StringField.TYPE_NOT_STORED);
  }
}
