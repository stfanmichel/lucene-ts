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

// Port of org.apache.lucene.document.StoredField (Lucene 5.2.1).
//
// Numeric overloads (int, float, long, double) cannot be told apart in TS: pass a boxed JavaNumber
// (new JInteger(5), new JLongBox(5n), ...) or use the static factories StoredField.ofInt/ofLong/ofFloat/ofDouble.

import { BytesRef } from "../util/BytesRef.js";
import { JDoubleBox, JFloatBox, JInteger, JLongBox, JavaNumber } from "../util/JavaNumber.js";
import { Field } from "./Field.js";
import { FieldType } from "./FieldType.js";

/** A field whose value is stored so that {@link IndexSearcher#doc} and {@link IndexReader#document} will return the field and its value. */
export class StoredField extends Field {
  /** Type for a stored-only field. */
  static readonly TYPE: FieldType = (() => {
    const t = new FieldType();
    t.setStored(true);
    t.freeze();
    return t;
  })();

  /**
   * StoredField(name, byte[] | BytesRef | String | boxed number)
   * StoredField(name, byte[] value, offset, length)
   */
  constructor(name: string, value: Uint8Array | BytesRef | string | JavaNumber, offset?: number, length?: number) {
    super(name, StoredField.TYPE);
    if (value instanceof JavaNumber) {
      this.fieldsData = value;
    } else if (offset !== undefined) {
      this.fieldsData = new BytesRef(value as Uint8Array, offset, length!);
    } else {
      // reuse Field's validation by building a Field with the same arguments
      this.fieldsData = new Field(name, value as string | BytesRef | Uint8Array, StoredField.TYPE).binaryValue() ?? (value as string);
    }
  }

  /** Create a stored-only field with an int value. */
  static ofInt(name: string, value: number): StoredField {
    return new StoredField(name, new JInteger(value));
  }

  /** Create a stored-only field with a long value. */
  static ofLong(name: string, value: bigint): StoredField {
    return new StoredField(name, new JLongBox(value));
  }

  /** Create a stored-only field with a float value. */
  static ofFloat(name: string, value: number): StoredField {
    return new StoredField(name, new JFloatBox(value));
  }

  /** Create a stored-only field with a double value. */
  static ofDouble(name: string, value: number): StoredField {
    return new StoredField(name, new JDoubleBox(value));
  }
}
