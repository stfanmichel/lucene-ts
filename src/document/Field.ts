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
//  - The deprecated Field.Index / Field.TermVector enums (and their constructors) are not ported.
//  - The protected Java field `tokenStream` is named `tokenStream_` (it clashes with the method tokenStream()).
//  - The private nested classes StringTokenStream / BinaryTokenStream (with ByteTermAttribute) are module-level.
//  - Field(name, Reader, type) and Field(name, TokenStream, type) are told apart from Field(name, String, type) by the runtime type.
//  - Numeric values are boxed (JavaNumber: JInteger, JLongBox, ...) so that the runtime class is known, as in Java.
//  - byte[] is Uint8Array; the overloads Field(name, byte[], type) / Field(name, byte[], offset, length, type) are
//    told apart by argument count; Field(name, type) (protected) by its two arguments.

import type { Analyzer } from "../analysis/Analyzer.js";
import { NumericTokenStream } from "../analysis/NumericTokenStream.js";
import { TokenStream } from "../analysis/TokenStream.js";
import { CharTermAttribute } from "../analysis/tokenattributes/CharTermAttribute.js";
import { OffsetAttribute } from "../analysis/tokenattributes/OffsetAttribute.js";
import { TermToBytesRefAttribute } from "../analysis/tokenattributes/TermToBytesRefAttribute.js";
import { IllegalArgumentException, NullPointerException } from "../errors.js";
import { Reader } from "../io/Reader.js";
import { Attribute, type AttributeClass } from "../util/Attribute.js";
import { AttributeFactory } from "../util/AttributeFactory.js";
import { AttributeImpl } from "../util/AttributeImpl.js";
import { IndexOptions } from "../index/IndexOptions.js";
import type { IndexableField } from "../index/IndexableField.js";
import { BytesRef } from "../util/BytesRef.js";
import { JByte, JDoubleBox, JFloatBox, JInteger, JLongBox, JShort, JavaNumber } from "../util/JavaNumber.js";
import { FieldType, FieldTypeNumericType } from "./FieldType.js";

/** Specifies whether and how a field should be stored. */
export enum FieldStore {
  /** Store the original field value in the index. */
  YES,
  /** Do not store the field value in the index. */
  NO,
}

type FieldsData = string | BytesRef | JavaNumber | Reader | null;

function simpleNameOf(o: unknown): string {
  if (typeof o === "string") return "String";
  if (o instanceof BytesRef) return "BytesRef";
  if (o instanceof JavaNumber) return o.simpleName();
  if (o instanceof Reader) return o.constructor.name;
  return "Object";
}

/** Attribute holding the BytesRef of a non-tokenized binary field. */
abstract class ByteTermAttribute extends TermToBytesRefAttribute {
  abstract setBytesRef(bytes: BytesRef): void;
}

class ByteTermAttributeImpl extends AttributeImpl implements ByteTermAttribute {
  static readonly attributeInterfaces: AttributeClass[] = [ByteTermAttribute, TermToBytesRefAttribute];
  private bytes: BytesRef | null = null;
  fillBytesRef(): void {}
  getBytesRef(): BytesRef {
    return this.bytes as BytesRef;
  }
  setBytesRef(bytes: BytesRef): void {
    this.bytes = bytes;
  }
  clear(): void {}
  copyTo(target: AttributeImpl): void {
    (target as ByteTermAttributeImpl).bytes = this.bytes;
  }
}
AttributeFactory.registerDefaultImpl(ByteTermAttribute, ByteTermAttributeImpl);

class BinaryTokenStream extends TokenStream {
  constructor() {
    super();
  }
  private readonly bytesAtt = this.addAttribute(ByteTermAttribute);
  private available = false;
  setValue(value: BytesRef): void {
    this.bytesAtt.setBytesRef(value);
  }
  incrementToken(): boolean {
    if (this.available) {
      this.clearAttributes();
      this.available = false;
      return true;
    }
    return false;
  }
  override reset(): void {
    this.available = true;
  }
}

class StringTokenStream extends TokenStream {
  constructor() {
    super();
  }
  private readonly termAttribute = this.addAttribute(CharTermAttribute);
  private readonly offsetAttribute = this.addAttribute(OffsetAttribute);
  private used = false;
  private value: string | null = null;
  setValue(value: string): void {
    this.value = value;
  }
  incrementToken(): boolean {
    if (this.used) {
      return false;
    }
    this.clearAttributes();
    this.termAttribute.append(this.value);
    this.offsetAttribute.setOffset(0, (this.value as string).length);
    this.used = true;
    return true;
  }
  override end(): void {
    super.end();
    const finalOffset = (this.value as string).length;
    this.offsetAttribute.setOffset(finalOffset, finalOffset);
  }
  override reset(): void {
    this.used = false;
  }
  override close(): void {
    this.value = null;
  }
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

  /** Pre-analyzed tokenStream for indexed fields; this is separate from fieldsData because you are allowed to have both; eg maybe field has a String value but you customize how it's tokenized */
  protected tokenStream_: TokenStream | null = null;

  /** Field's boost */
  protected boost_ = 1.0;

  /**
   * Field(name, type): expert, for subclasses that set fieldsData themselves.
   * Field(name, value, type): create a field with a String or BytesRef or byte[] value, or a Reader (indexed, not stored),
   * or a pre-analyzed TokenStream (indexed, tokenized, not stored).
   * Field(name, bytes, offset, length, type): create a stored field with binary value.
   */
  constructor(name: string, type: FieldType);
  constructor(name: string, value: string | BytesRef | Uint8Array | Reader | TokenStream, type: FieldType);
  constructor(name: string, value: Uint8Array, offset: number, length: number, type: FieldType);
  constructor(name: string, a: FieldType | string | BytesRef | Uint8Array | Reader | TokenStream, b?: FieldType | number, c?: number, d?: FieldType) {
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
    if (value instanceof Reader) {
      // Field(name, Reader, type)
      if (type === null || type === undefined) {
        throw new IllegalArgumentException("type cannot be null");
      }
      if (type.stored()) {
        throw new IllegalArgumentException("fields with a Reader value cannot be stored");
      }
      if (type.indexOptions() !== IndexOptions.NONE && !type.tokenized()) {
        throw new IllegalArgumentException("non-tokenized fields must use String values");
      }
      this.name_ = name;
      this.fieldsData = value;
      this.type = type;
      return;
    }
    if (value instanceof TokenStream) {
      // Field(name, TokenStream, type)
      if (type.indexOptions() === IndexOptions.NONE || !type.tokenized()) {
        throw new IllegalArgumentException("TokenStream fields must be indexed and tokenized");
      }
      if (type.stored()) {
        throw new IllegalArgumentException("TokenStream fields cannot be stored");
      }
      this.name_ = name;
      this.fieldsData = null;
      this.tokenStream_ = value;
      this.type = type;
      return;
    }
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

  /** The value of the field as a Reader, or null. If null, the String value or binary value is used. */
  readerValue(): Reader | null {
    return this.fieldsData instanceof Reader ? this.fieldsData : null;
  }

  /** The TokenStream for this field to be used when indexing, or null. */
  tokenStreamValue(): TokenStream | null {
    return this.tokenStream_;
  }

  /** Expert: change the value of this field. */
  setReaderValue(value: Reader): void {
    if (!(this.fieldsData instanceof Reader)) {
      throw new IllegalArgumentException("cannot change value type from " + simpleNameOf(this.fieldsData) + " to Reader");
    }
    this.fieldsData = value;
  }

  /** Expert: sets the token stream to be used for indexing and causes isIndexed() and isTokenized() to return true. */
  setTokenStream(tokenStream: TokenStream): void {
    if (this.type.indexOptions() === IndexOptions.NONE || !this.type.tokenized()) {
      throw new IllegalArgumentException("TokenStream fields must be indexed and tokenized");
    }
    if (this.type.numericType() !== null) {
      throw new IllegalArgumentException("cannot set private TokenStream on numeric fields");
    }
    this.tokenStream_ = tokenStream;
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

  tokenStream(analyzer: Analyzer, reuse: TokenStream | null): TokenStream | null {
    if (this.fieldType().indexOptions() === IndexOptions.NONE) {
      // Not indexed
      return null;
    }

    const numericType = this.fieldType().numericType();
    if (numericType !== null) {
      if (!(reuse instanceof NumericTokenStream && reuse.getPrecisionStep() === this.type.numericPrecisionStep())) {
        // lazy init the TokenStream as it is heavy to instantiate (attributes,...) if not needed (stored field loading)
        reuse = new NumericTokenStream(this.type.numericPrecisionStep());
      }
      const nts = reuse as NumericTokenStream;
      // initialize value in TokenStream
      const val = this.fieldsData as JavaNumber;
      switch (numericType) {
        case FieldTypeNumericType.INT:
          nts.setIntValue(val.intValue());
          break;
        case FieldTypeNumericType.LONG:
          nts.setLongValue(val.longValue());
          break;
        case FieldTypeNumericType.FLOAT:
          nts.setFloatValue(val.floatValue());
          break;
        case FieldTypeNumericType.DOUBLE:
          nts.setDoubleValue(val.doubleValue());
          break;
        default:
          throw new Error("Should never get here");
      }
      return reuse;
    }

    if (!this.fieldType().tokenized()) {
      if (this.stringValue() !== null) {
        if (!(reuse instanceof StringTokenStream)) {
          // lazy init the TokenStream as it is heavy to instantiate (attributes,...) if not needed
          reuse = new StringTokenStream();
        }
        (reuse as StringTokenStream).setValue(this.stringValue() as string);
        return reuse;
      } else if (this.binaryValue() !== null) {
        if (!(reuse instanceof BinaryTokenStream)) {
          reuse = new BinaryTokenStream();
        }
        (reuse as BinaryTokenStream).setValue(this.binaryValue() as BytesRef);
        return reuse;
      } else {
        throw new IllegalArgumentException("Non-Tokenized Fields must have a String value");
      }
    }

    if (this.tokenStream_ !== null) {
      return this.tokenStream_;
    } else if (this.readerValue() !== null) {
      return analyzer.tokenStream(this.name(), this.readerValue() as Reader);
    } else if (this.stringValue() !== null) {
      return analyzer.tokenStream(this.name(), this.stringValue() as string);
    }

    throw new IllegalArgumentException("Field must have either TokenStream, String, Reader or Number value; got " + this);
  }
}
