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

// Port of org.apache.lucene.document.Field (Lucene 5.2.1) -- everything except analysis.
//
// Deviations:
//  - Not ported until analysis exists (milestone M7): the Reader and TokenStream constructors/setters
//    (setReaderValue, setTokenStream, tokenStreamValue) and the working tokenStream(); tokenStream() throws
//    UnsupportedOperationException. The deprecated Field.Index / Field.TermVector enums are not ported.
//  - Numeric values are boxed (JavaNumber: JInteger, JLongBox, ...) so that the runtime class is known, as in Java.
//  - byte[] is Uint8Array; the overloads Field(name, byte[], type) / Field(name, byte[], offset, length, type) are
//    told apart by argument count; Field(name, type) (protected) by its two arguments.

import { IllegalArgumentException, UnsupportedOperationException } from "../errors.js";
import { IndexOptions } from "../index/IndexOptions.js";
import type { IndexableField } from "../index/IndexableField.js";
import { BytesRef } from "../util/BytesRef.js";
import { JByte, JDoubleBox, JFloatBox, JInteger, JLongBox, JShort, JavaNumber } from "../util/JavaNumber.js";
import { FieldType } from "./FieldType.js";

/** Specifies whether and how a field should be stored. */
export enum FieldStore {
  /** Store the original field value in the index. */
  YES,
  /** Do not store the field value in the index. */
  NO,
}

type FieldsData = string | BytesRef | JavaNumber | null;

function simpleNameOf(o: unknown): string {
  if (typeof o === "string") return "String";
  if (o instanceof BytesRef) return "BytesRef";
  if (o instanceof JavaNumber) return o.simpleName();
  return "Object";
}

/**
 * Expert: directly create a field for a document. Most users should use one of the sugar subclasses: TextField,
 * StringField, StoredField, NumericDocValuesField, ...
 */
export class Field implements IndexableField {
  /** Specifies whether and how a field should be stored. */
  static readonly Store = FieldStore;

  /** Field's type */
  protected readonly type: FieldType;

  /** Field's name */
  protected readonly name_: string;

  /** Field's value */
  protected fieldsData: FieldsData = null;

  /** Field's boost */
  protected boost_ = 1.0;

  /**
   * Field(name, type): expert, for subclasses that set fieldsData themselves.
   * Field(name, value, type): create a field with a String or BytesRef or byte[] value.
   * Field(name, bytes, offset, length, type): create a stored field with binary value.
   */
  constructor(name: string, type: FieldType);
  constructor(name: string, value: string | BytesRef | Uint8Array, type: FieldType);
  constructor(name: string, value: Uint8Array, offset: number, length: number, type: FieldType);
  constructor(name: string, a: FieldType | string | BytesRef | Uint8Array, b?: FieldType | number, c?: number, d?: FieldType) {
    if (name === null || name === undefined) {
      throw new IllegalArgumentException("name cannot be null");
    }
    if (a instanceof FieldType) {
      // Field(String name, FieldType type)
      this.name_ = name;
      this.type = a;
      return;
    }
    if (d !== undefined) {
      // Field(name, byte[] value, offset, length, type)
      const bytes = a as Uint8Array;
      this.fieldsData = new BytesRef(bytes, b as number, c as number);
      this.type = d;
      this.name_ = name;
      return;
    }
    const type = b as FieldType;
    const value = a;
    if (value === null || value === undefined) {
      throw new IllegalArgumentException(typeof value === "string" ? "value cannot be null" : "bytes cannot be null");
    }
    if (typeof value === "string") {
      if (!type.stored() && type.indexOptions() === IndexOptions.NONE) {
        throw new IllegalArgumentException("it doesn't make sense to have a field that is neither indexed nor stored");
      }
      this.type = type;
      this.name_ = name;
      this.fieldsData = value;
    } else {
      // BytesRef or byte[]
      this.fieldsData = value instanceof BytesRef ? value : new BytesRef(value, 0, value.length);
      this.type = type;
      this.name_ = name;
    }
  }

  /** The value of the field as a String, or null. If null, the Reader value or binary value is used. */
  stringValue(): string | null {
    if (typeof this.fieldsData === "string" || this.fieldsData instanceof JavaNumber) {
      return this.fieldsData.toString();
    }
    return null;
  }

  /** The value of the field as a Reader (not ported yet), or null. */
  readerValue(): unknown | null {
    return null;
  }

  /** Expert: change the value of this field. */
  setStringValue(value: string): void {
    if (typeof this.fieldsData !== "string") {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to String");
    }
    if (value === null || value === undefined) {
      throw new IllegalArgumentException("value cannot be null");
    }
    this.fieldsData = value;
  }

  /** Expert: change the value of this field. */
  setBytesValue(value: Uint8Array | BytesRef): void {
    const ref = value instanceof BytesRef ? value : new BytesRef(value, 0, value.length);
    if (!(this.fieldsData instanceof BytesRef)) {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to BytesRef");
    }
    if (this.type.indexOptions() !== IndexOptions.NONE) {
      throw new IllegalArgumentException("cannot set a BytesRef value on an indexed field");
    }
    this.fieldsData = ref;
  }

  /** Expert: change the value of this field. */
  setByteValue(value: number): void {
    if (!(this.fieldsData instanceof JByte)) {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to Byte");
    }
    this.fieldsData = new JByte(value);
  }

  /** Expert: change the value of this field. */
  setShortValue(value: number): void {
    if (!(this.fieldsData instanceof JShort)) {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to Short");
    }
    this.fieldsData = new JShort(value);
  }

  /** Expert: change the value of this field. */
  setIntValue(value: number): void {
    if (!(this.fieldsData instanceof JInteger)) {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to Integer");
    }
    this.fieldsData = new JInteger(value);
  }

  /** Expert: change the value of this field. */
  setLongValue(value: bigint): void {
    if (!(this.fieldsData instanceof JLongBox)) {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to Long");
    }
    this.fieldsData = new JLongBox(value);
  }

  /** Expert: change the value of this field. */
  setFloatValue(value: number): void {
    if (!(this.fieldsData instanceof JFloatBox)) {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to Float");
    }
    this.fieldsData = new JFloatBox(value);
  }

  /** Expert: change the value of this field. */
  setDoubleValue(value: number): void {
    if (!(this.fieldsData instanceof JDoubleBox)) {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to Double");
    }
    this.fieldsData = new JDoubleBox(value);
  }

  name(): string {
    return this.name_;
  }

  boost(): number {
    return this.boost_;
  }

  /** Sets the boost factor on this field. */
  setBoost(boost: number): void {
    boost = Math.fround(boost);
    if (boost !== 1.0) {
      if (this.type.indexOptions() === IndexOptions.NONE || this.type.omitNorms()) {
        throw new IllegalArgumentException("You cannot set an index-time boost on an unindexed field, or one that omits norms");
      }
    }
    this.boost_ = boost;
  }

  numericValue(): JavaNumber | null {
    if (this.fieldsData instanceof JavaNumber) {
      return this.fieldsData;
    }
    return null;
  }

  binaryValue(): BytesRef | null {
    if (this.fieldsData instanceof BytesRef) {
      return this.fieldsData;
    }
    return null;
  }

  /** Prints a Field for human consumption. */
  toString(): string {
    let result = "";
    result += this.type.toString();
    result += "<";
    result += this.name_;
    result += ":";
    if (this.fieldsData !== null) {
      result += this.fieldsData.toString();
    }
    result += ">";
    return result;
  }

  /** Returns the {@link FieldType} for this field. */
  fieldType(): FieldType {
    return this.type;
  }

  tokenStream(_analyzer: unknown, _reuse: unknown): unknown {
    throw new UnsupportedOperationException("Field.tokenStream needs the analysis package (milestone M7)");
  }
}
