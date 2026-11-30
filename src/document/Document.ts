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

// Port of org.apache.lucene.document.Document (Lucene 5.2.1).

import type { IndexableField } from "../index/IndexableField.js";
import type { BytesRef } from "../util/BytesRef.js";

const NO_STRINGS: string[] = [];

/**
 * Documents are the unit of indexing and search. A Document is a set of fields. Each field has a name and a textual
 * value.
 * <p>Note that fields which are <i>not</i> {@link IndexableFieldType#stored() stored} are <i>not</i> available in
 * documents retrieved from the index, e.g. with {@link ScoreDoc#doc} or {@link IndexReader#document}.</p>
 */
export class Document implements Iterable<IndexableField> {
  private readonly fields: IndexableField[] = [];

  /** Constructs a new document with no fields. */
  constructor() {}

  [Symbol.iterator](): Iterator<IndexableField> {
    return this.fields[Symbol.iterator]();
  }

  /** Adds a field to a document. */
  add(field: IndexableField): void {
    this.fields.push(field);
  }

  /** Removes field with the specified name from the document. Only the first one is removed. */
  removeField(name: string): void {
    for (let i = 0; i < this.fields.length; i++) {
      if (this.fields[i]!.name() === name) {
        this.fields.splice(i, 1);
        return;
      }
    }
  }

  /** Removes all fields with the given name from the document. */
  removeFields(name: string): void {
    for (let i = this.fields.length - 1; i >= 0; i--) {
      if (this.fields[i]!.name() === name) {
        this.fields.splice(i, 1);
      }
    }
  }

  /** Returns an array of byte arrays for of the fields that have the name specified as the method parameter. */
  getBinaryValues(name: string): BytesRef[] {
    const result: BytesRef[] = [];
    for (const field of this.fields) {
      if (field.name() === name) {
        const bytes = field.binaryValue();
        if (bytes !== null) {
          result.push(bytes);
        }
      }
    }
    return result;
  }

  /** Returns an array of bytes for the first (or only) field that has the name specified. */
  getBinaryValue(name: string): BytesRef | null {
    for (const field of this.fields) {
      if (field.name() === name) {
        const bytes = field.binaryValue();
        if (bytes !== null) {
          return bytes;
        }
      }
    }
    return null;
  }

  /** Returns a field with the given name if any exist in this document, or null. */
  getField(name: string): IndexableField | null {
    for (const field of this.fields) {
      if (field.name() === name) {
        return field;
      }
    }
    return null;
  }

  /** Returns an array of IndexableFields with the given name. */
  getFields(): IndexableField[];
  getFields(name: string): IndexableField[];
  getFields(name?: string): IndexableField[] {
    if (name === undefined) {
      return this.fields;
    }
    return this.fields.filter((f) => f.name() === name);
  }

  /** Returns an array of values of the field specified as the method parameter. */
  getValues(name: string): string[] {
    const result: string[] = [];
    for (const field of this.fields) {
      const s = field.stringValue();
      if (field.name() === name && s !== null) {
        result.push(s);
      }
    }
    if (result.length === 0) {
      return NO_STRINGS;
    }
    return result;
  }

  /** Returns the string value of the field with the given name if any exist in this document, or null. */
  get(name: string): string | null {
    for (const field of this.fields) {
      const s = field.stringValue();
      if (field.name() === name && s !== null) {
        return s;
      }
    }
    return null;
  }

  /** Prints the fields of a document for human consumption. */
  toString(): string {
    let buffer = "Document<";
    for (let i = 0; i < this.fields.length; i++) {
      buffer += this.fields[i]!.toString();
      if (i !== this.fields.length - 1) {
        buffer += " ";
      }
    }
    buffer += ">";
    return buffer;
  }
}
