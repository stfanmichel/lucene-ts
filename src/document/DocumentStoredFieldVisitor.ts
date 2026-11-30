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

// Port of org.apache.lucene.document.DocumentStoredFieldVisitor (Lucene 5.2.1).
//
// The overloaded constructors (Set<String>, String..., none) are merged: pass an iterable of field names, or nothing
// to load every stored field. Numeric values are boxed (see util/JavaNumber.ts).

import type { FieldInfo } from "../index/FieldInfo.js";
import { StoredFieldVisitor, StoredFieldVisitorStatus } from "../index/StoredFieldVisitor.js";
import { decodeUtf8Java } from "../util/JavaUtf8Decoder.js";
import { JDoubleBox, JFloatBox, JInteger, JLongBox } from "../util/JavaNumber.js";
import { Document } from "./Document.js";
import { Field } from "./Field.js";
import { FieldType } from "./FieldType.js";
import { StoredField } from "./StoredField.js";
import { TextField } from "./TextField.js";

/**
 * A {@link StoredFieldVisitor} that creates a {@link Document} containing all stored fields, or only specific
 * requested fields provided to {@link DocumentStoredFieldVisitor(Set)}.
 * <p>This is used by {@link IndexReader#document(int)} to load a document.</p>
 */
export class DocumentStoredFieldVisitor extends StoredFieldVisitor {
  private readonly doc = new Document();
  private readonly fieldsToAdd: ReadonlySet<string> | null;

  /** Load only fields named in the given names, or all stored fields when omitted. */
  constructor(fieldsToAdd?: Iterable<string>) {
    super();
    this.fieldsToAdd = fieldsToAdd === undefined ? null : new Set(fieldsToAdd);
  }

  override binaryField(fieldInfo: FieldInfo, value: Uint8Array): void {
    this.doc.add(new StoredField(fieldInfo.name, value));
  }

  override stringField(fieldInfo: FieldInfo, value: Uint8Array): void {
    const ft = new FieldType(TextField.TYPE_STORED);
    ft.setStoreTermVectors(fieldInfo.hasVectors());
    ft.setOmitNorms(fieldInfo.omitsNorms());
    ft.setIndexOptions(fieldInfo.getIndexOptions());
    this.doc.add(new Field(fieldInfo.name, decodeUtf8Java(value, 0, value.length), ft));
  }

  override intField(fieldInfo: FieldInfo, value: number): void {
    this.doc.add(new StoredField(fieldInfo.name, new JInteger(value)));
  }

  override longField(fieldInfo: FieldInfo, value: bigint): void {
    this.doc.add(new StoredField(fieldInfo.name, new JLongBox(value)));
  }

  override floatField(fieldInfo: FieldInfo, value: number): void {
    this.doc.add(new StoredField(fieldInfo.name, new JFloatBox(value)));
  }

  override doubleField(fieldInfo: FieldInfo, value: number): void {
    this.doc.add(new StoredField(fieldInfo.name, new JDoubleBox(value)));
  }

  needsField(fieldInfo: FieldInfo): StoredFieldVisitorStatus {
    return this.fieldsToAdd === null || this.fieldsToAdd.has(fieldInfo.name) ? StoredFieldVisitorStatus.YES : StoredFieldVisitorStatus.NO;
  }

  /** Retrieve the visited document. */
  getDocument(): Document {
    return this.doc;
  }
}
