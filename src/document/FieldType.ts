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

// Port of org.apache.lucene.document.FieldType (Lucene 5.2.1).
//
// Deviations: NumericType is a numeric TS enum (INT, LONG, FLOAT, DOUBLE; `null` = no numeric type); hashCode()
// follows Java's formula where enum hash codes (identity based in Java) are replaced by their ordinal.

import { IllegalArgumentException, IllegalStateException, NullPointerException } from "../errors.js";
import { DocValuesType } from "../index/DocValuesType.js";
import { IndexOptions } from "../index/IndexOptions.js";
import type { IndexableFieldType } from "../index/IndexableFieldType.js";
import { NumericUtils } from "../util/NumericUtils.js";

/** Data type of the numeric value */
export enum FieldTypeNumericType {
  /** 32-bit integer numeric type */
  INT,
  /** 64-bit long numeric type */
  LONG,
  /** 32-bit float numeric type */
  FLOAT,
  /** 64-bit double numeric type */
  DOUBLE,
}

/** Describes the properties of a field. */
export class FieldType implements IndexableFieldType {
  /** Data type of the numeric value */
  static readonly NumericType = FieldTypeNumericType;

  private stored_ = false;
  private tokenized_ = true;
  private storeTermVectors_ = false;
  private storeTermVectorOffsets_ = false;
  private storeTermVectorPositions_ = false;
  private storeTermVectorPayloads_ = false;
  private omitNorms_ = false;
  private indexOptions_: IndexOptions = IndexOptions.NONE;
  private numericType_: FieldTypeNumericType | null = null;
  private frozen = false;
  private numericPrecisionStep_: number = NumericUtils.PRECISION_STEP_DEFAULT;
  private docValuesType_: DocValuesType = DocValuesType.NONE;

  /** Create a new FieldType with default properties, or copy the properties from an existing FieldType. */
  constructor(ref?: FieldType) {
    if (ref !== undefined) {
      this.stored_ = ref.stored();
      this.tokenized_ = ref.tokenized();
      this.storeTermVectors_ = ref.storeTermVectors();
      this.storeTermVectorOffsets_ = ref.storeTermVectorOffsets();
      this.storeTermVectorPositions_ = ref.storeTermVectorPositions();
      this.storeTermVectorPayloads_ = ref.storeTermVectorPayloads();
      this.omitNorms_ = ref.omitNorms();
      this.indexOptions_ = ref.indexOptions();
      this.numericType_ = ref.numericType();
      this.numericPrecisionStep_ = ref.numericPrecisionStep();
      this.docValuesType_ = ref.docValuesType();
    }
  }

  /** Throws an exception if this FieldType is frozen. Subclasses should call this within setters for additional state. */
  protected checkIfFrozen(): void {
    if (this.frozen) {
      throw new IllegalStateException("this FieldType is already frozen and cannot be changed");
    }
  }

  /** Prevents future changes. Note, it is recommended that this is called once the FieldTypes's properties have been set, to prevent unintentional state changes. */
  freeze(): void {
    this.frozen = true;
  }

  stored(): boolean {
    return this.stored_;
  }

  /** Set to true to store this field. */
  setStored(value: boolean): void {
    this.checkIfFrozen();
    this.stored_ = value;
  }

  tokenized(): boolean {
    return this.tokenized_;
  }

  /** Set to true to tokenize this field's contents via the configured Analyzer. */
  setTokenized(value: boolean): void {
    this.checkIfFrozen();
    this.tokenized_ = value;
  }

  storeTermVectors(): boolean {
    return this.storeTermVectors_;
  }

  /** Set to true if this field's indexed form should be also stored into term vectors. */
  setStoreTermVectors(value: boolean): void {
    this.checkIfFrozen();
    this.storeTermVectors_ = value;
  }

  storeTermVectorOffsets(): boolean {
    return this.storeTermVectorOffsets_;
  }

  /** Set to true to also store token character offsets into the term vector for this field. */
  setStoreTermVectorOffsets(value: boolean): void {
    this.checkIfFrozen();
    this.storeTermVectorOffsets_ = value;
  }

  storeTermVectorPositions(): boolean {
    return this.storeTermVectorPositions_;
  }

  /** Set to true to also store token positions into the term vector for this field. */
  setStoreTermVectorPositions(value: boolean): void {
    this.checkIfFrozen();
    this.storeTermVectorPositions_ = value;
  }

  storeTermVectorPayloads(): boolean {
    return this.storeTermVectorPayloads_;
  }

  /** Set to true to also store token payloads into the term vector for this field. */
  setStoreTermVectorPayloads(value: boolean): void {
    this.checkIfFrozen();
    this.storeTermVectorPayloads_ = value;
  }

  omitNorms(): boolean {
    return this.omitNorms_;
  }

  /** Set to true to omit normalization values for the field. */
  setOmitNorms(value: boolean): void {
    this.checkIfFrozen();
    this.omitNorms_ = value;
  }

  indexOptions(): IndexOptions {
    return this.indexOptions_;
  }

  /** Sets the indexing options for the field. */
  setIndexOptions(value: IndexOptions): void {
    this.checkIfFrozen();
    if (value === null || value === undefined) {
      throw new NullPointerException("IndexOptions cannot be null");
    }
    this.indexOptions_ = value;
  }

  /** Specifies the field's numeric type. */
  setNumericType(type: FieldTypeNumericType | null): void {
    this.checkIfFrozen();
    this.numericType_ = type;
  }

  /** NumericType: if non-null then the field's value will be indexed numerically so that NumericRangeQuery can be used at search time. */
  numericType(): FieldTypeNumericType | null {
    return this.numericType_;
  }

  /** Sets the numeric precision step for the field. */
  setNumericPrecisionStep(precisionStep: number): void {
    this.checkIfFrozen();
    if (precisionStep < 1) {
      throw new IllegalArgumentException("precisionStep must be >= 1 (got " + precisionStep + ")");
    }
    this.numericPrecisionStep_ = precisionStep;
  }

  /** Returns the numeric precision step for the field. */
  numericPrecisionStep(): number {
    return this.numericPrecisionStep_;
  }

  /** Prints a Field for human consumption. */
  toString(): string {
    let result = "";
    if (this.stored()) {
      result += "stored";
    }
    if (this.indexOptions_ !== IndexOptions.NONE) {
      if (result.length > 0) result += ",";
      result += "indexed";
      if (this.tokenized()) {
        result += ",tokenized";
      }
      if (this.storeTermVectors()) {
        result += ",termVector";
      }
      if (this.storeTermVectorOffsets()) {
        result += ",termVectorOffsets";
      }
      if (this.storeTermVectorPositions()) {
        result += ",termVectorPosition";
      }
      if (this.storeTermVectorPayloads()) {
        result += ",termVectorPayloads";
      }
      if (this.omitNorms()) {
        result += ",omitNorms";
      }
      if (this.indexOptions_ !== IndexOptions.DOCS_AND_FREQS_AND_POSITIONS) {
        result += ",indexOptions=";
        result += IndexOptions[this.indexOptions_];
      }
      if (this.numericType_ !== null) {
        result += ",numericType=";
        result += FieldTypeNumericType[this.numericType_];
        result += ",numericPrecisionStep=";
        result += this.numericPrecisionStep_;
      }
    }
    if (this.docValuesType_ !== DocValuesType.NONE) {
      if (result.length > 0) {
        result += ",";
      }
      result += "docValuesType=";
      result += DocValuesType[this.docValuesType_];
    }
    return result;
  }

  docValuesType(): DocValuesType {
    return this.docValuesType_;
  }

  /** Sets the field's DocValuesType */
  setDocValuesType(type: DocValuesType): void {
    this.checkIfFrozen();
    if (type === null || type === undefined) {
      throw new NullPointerException("DocValuesType cannot be null");
    }
    this.docValuesType_ = type;
  }

  /** Java's hashCode(): enum hash codes are identity hashes in Java, the ordinal is used here. */
  hashCode(): number {
    const prime = 31;
    let result = 1;
    result = (Math.imul(prime, result) + this.docValuesType_) | 0;
    result = (Math.imul(prime, result) + this.indexOptions_) | 0;
    result = (Math.imul(prime, result) + this.numericPrecisionStep_) | 0;
    result = (Math.imul(prime, result) + (this.numericType_ === null ? 0 : this.numericType_)) | 0;
    result = (Math.imul(prime, result) + (this.omitNorms_ ? 1231 : 1237)) | 0;
    result = (Math.imul(prime, result) + (this.storeTermVectorOffsets_ ? 1231 : 1237)) | 0;
    result = (Math.imul(prime, result) + (this.storeTermVectorPayloads_ ? 1231 : 1237)) | 0;
    result = (Math.imul(prime, result) + (this.storeTermVectorPositions_ ? 1231 : 1237)) | 0;
    result = (Math.imul(prime, result) + (this.storeTermVectors_ ? 1231 : 1237)) | 0;
    result = (Math.imul(prime, result) + (this.stored_ ? 1231 : 1237)) | 0;
    result = (Math.imul(prime, result) + (this.tokenized_ ? 1231 : 1237)) | 0;
    return result;
  }

  equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if (Object.getPrototypeOf(this) !== Object.getPrototypeOf(obj)) return false;
    const other = obj as FieldType;
    return (
      this.docValuesType_ === other.docValuesType_ &&
      this.indexOptions_ === other.indexOptions_ &&
      this.numericPrecisionStep_ === other.numericPrecisionStep_ &&
      this.numericType_ === other.numericType_ &&
      this.omitNorms_ === other.omitNorms_ &&
      this.storeTermVectorOffsets_ === other.storeTermVectorOffsets_ &&
      this.storeTermVectorPayloads_ === other.storeTermVectorPayloads_ &&
      this.storeTermVectorPositions_ === other.storeTermVectorPositions_ &&
      this.storeTermVectors_ === other.storeTermVectors_ &&
      this.stored_ === other.stored_ &&
      this.tokenized_ === other.tokenized_
    );
  }
}
