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

// Port of org.apache.lucene.analysis.NumericTokenStream (Lucene 5.2.1).
// Deviations: NumericTermAttribute is an abstract class (lookup key) and NumericTermAttributeImpl is exported next to it; long values are bigint,
// int/float values are numbers; the registered default implementation replaces Java's "Impl" naming convention.

import { IllegalArgumentException, IllegalStateException } from "../errors.js";
import { Attribute, type AttributeClass } from "../util/Attribute.js";
import { AttributeFactory } from "../util/AttributeFactory.js";
import { AttributeImpl } from "../util/AttributeImpl.js";
import type { AttributeReflector } from "../util/AttributeReflector.js";
import { BytesRef } from "../util/BytesRef.js";
import { BytesRefBuilder } from "../util/BytesRefBuilder.js";
import { NumericUtils } from "../util/NumericUtils.js";
import { lassert } from "../util/assertions.js";
import { CharTermAttribute } from "./tokenattributes/CharTermAttribute.js";
import { PositionIncrementAttribute } from "./tokenattributes/PositionIncrementAttribute.js";
import { TermToBytesRefAttribute } from "./tokenattributes/TermToBytesRefAttribute.js";
import { TypeAttribute } from "./tokenattributes/TypeAttribute.js";
import { TokenStream } from "./TokenStream.js";

/** Expert: Use this attribute to get the details of the currently generated token. */
export abstract class NumericTermAttribute extends Attribute {
  /** Returns current shift value, undefined before first token */
  abstract getShift(): number;
  /** Returns current token's raw value as long with all {@link #getShift} applied, undefined before first token */
  abstract getRawValue(): bigint;
  /** Returns value size in bits (32 for float, int; 64 for double, long) */
  abstract getValueSize(): number;
  /** Don't call this method! @internal */
  abstract init(value: bigint, valSize: number, precisionStep: number, shift: number): void;
  /** Don't call this method! @internal */
  abstract setShift(shift: number): void;
  /** Don't call this method! @internal */
  abstract incShift(): number;
}

/** Implementation of {@link NumericTermAttribute}. */
export class NumericTermAttributeImpl extends AttributeImpl implements NumericTermAttribute, TermToBytesRefAttribute {
  static readonly attributeInterfaces: AttributeClass[] = [NumericTermAttribute, TermToBytesRefAttribute];

  private value = 0n;
  private valueSize = 0;
  private shift = 0;
  private precisionStep = 0;
  private bytes = new BytesRefBuilder();

  getBytesRef(): BytesRef {
    return this.bytes.get();
  }

  fillBytesRef(): void {
    lassert(() => this.valueSize === 64 || this.valueSize === 32);
    if (this.valueSize === 64) {
      NumericUtils.longToPrefixCoded(this.value, this.shift, this.bytes);
    } else {
      NumericUtils.intToPrefixCoded(Number(BigInt.asIntN(32, this.value)), this.shift, this.bytes);
    }
  }

  getShift(): number {
    return this.shift;
  }

  setShift(shift: number): void {
    this.shift = shift;
  }

  incShift(): number {
    return (this.shift += this.precisionStep);
  }

  getRawValue(): bigint {
    // Java: value & ~((1L << shift) - 1L), the shift count is taken modulo 64
    const s = BigInt(this.shift & 63);
    return BigInt.asIntN(64, this.value & ~((1n << s) - 1n));
  }

  getValueSize(): number {
    return this.valueSize;
  }

  init(value: bigint, valueSize: number, precisionStep: number, shift: number): void {
    this.value = value;
    this.valueSize = valueSize;
    this.precisionStep = precisionStep;
    this.shift = shift;
  }

  clear(): void {
    // this attribute has no contents to clear! we keep it untouched as it's fully controlled by outer class.
  }

  override reflectWith(reflector: AttributeReflector): void {
    this.fillBytesRef();
    reflector.reflect(TermToBytesRefAttribute, "bytes", this.bytes.toBytesRef());
    reflector.reflect(NumericTermAttribute, "shift", this.shift);
    reflector.reflect(NumericTermAttribute, "rawValue", this.getRawValue());
    reflector.reflect(NumericTermAttribute, "valueSize", this.valueSize);
  }

  copyTo(target: AttributeImpl): void {
    const a = target as unknown as NumericTermAttribute;
    a.init(this.value, this.valueSize, this.precisionStep, this.shift);
  }

  override clone(): NumericTermAttributeImpl {
    const t = super.clone() as NumericTermAttributeImpl;
    t.bytes = new BytesRefBuilder();
    t.bytes.copyBytes(this.bytes.get());
    return t;
  }

  override hashCode(): number {
    const v = BigInt.asUintN(64, this.value);
    const lh = Number(BigInt.asIntN(32, v ^ (v >> 32n)));
    let h = 1;
    h = (Math.imul(31, h) + this.precisionStep) | 0;
    h = (Math.imul(31, h) + this.shift) | 0;
    h = (Math.imul(31, h) + lh) | 0;
    h = (Math.imul(31, h) + this.valueSize) | 0;
    return h;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    if (obj.constructor !== this.constructor) return false;
    const other = obj as NumericTermAttributeImpl;
    return this.precisionStep === other.precisionStep && this.shift === other.shift && this.value === other.value && this.valueSize === other.valueSize;
  }
}
AttributeFactory.registerDefaultImpl(NumericTermAttribute, NumericTermAttributeImpl);

class NumericAttributeFactory extends AttributeFactory {
  private readonly delegate: AttributeFactory;

  constructor(delegate: AttributeFactory) {
    super();
    this.delegate = delegate;
  }

  createAttributeInstance(attClass: AttributeClass): AttributeImpl {
    if (attClass === CharTermAttribute || attClass.prototype instanceof CharTermAttribute) {
      throw new IllegalArgumentException("NumericTokenStream does not support CharTermAttribute.");
    }
    return this.delegate.createAttributeInstance(attClass);
  }
}

/** Expert: This class provides a {@link TokenStream} for indexing numeric values that can be used by {@link NumericRangeQuery}. */
export class NumericTokenStream extends TokenStream {
  /** The full precision token gets this token type assigned. */
  static readonly TOKEN_TYPE_FULL_PREC = "fullPrecNumeric";
  /** The lower precision tokens gets this token type assigned. */
  static readonly TOKEN_TYPE_LOWER_PREC = "lowerPrecNumeric";

  static readonly NumericTermAttribute = NumericTermAttribute;
  static readonly NumericTermAttributeImpl = NumericTermAttributeImpl;

  private readonly numericAtt: NumericTermAttribute;
  private readonly typeAtt: TypeAttribute;
  private readonly posIncrAtt: PositionIncrementAttribute;

  private valSize = 0; // valSize==0 means not initialized
  private readonly precisionStep: number;

  /** Creates a token stream for numeric values using the default precisionStep {@link NumericUtils#PRECISION_STEP_DEFAULT} (16) (or the given one, optionally with an AttributeFactory). */
  constructor(precisionStep?: number);
  constructor(factory: AttributeFactory, precisionStep: number);
  constructor(a?: number | AttributeFactory, b?: number) {
    let factory: AttributeFactory = AttributeFactory.DEFAULT_ATTRIBUTE_FACTORY;
    let precisionStep: number = NumericUtils.PRECISION_STEP_DEFAULT;
    if (typeof a === "number") precisionStep = a;
    else if (a !== undefined) {
      factory = a;
      precisionStep = b!;
    }
    super(new NumericAttributeFactory(factory));
    if (precisionStep < 1) throw new IllegalArgumentException("precisionStep must be >=1");
    this.numericAtt = this.addAttribute(NumericTermAttribute);
    this.typeAtt = this.addAttribute(TypeAttribute);
    this.posIncrAtt = this.addAttribute(PositionIncrementAttribute);
    this.precisionStep = precisionStep;
    this.numericAtt.setShift(-precisionStep);
  }

  /** Initializes the token stream with the supplied <code>long</code> value. */
  setLongValue(value: bigint): this {
    this.numericAtt.init(value, (this.valSize = 64), this.precisionStep, -this.precisionStep);
    return this;
  }

  /** Initializes the token stream with the supplied <code>int</code> value. */
  setIntValue(value: number): this {
    this.numericAtt.init(BigInt(value | 0), (this.valSize = 32), this.precisionStep, -this.precisionStep);
    return this;
  }

  /** Initializes the token stream with the supplied <code>double</code> value. */
  setDoubleValue(value: number): this {
    this.numericAtt.init(NumericUtils.doubleToSortableLong(value), (this.valSize = 64), this.precisionStep, -this.precisionStep);
    return this;
  }

  /** Initializes the token stream with the supplied <code>float</code> value. */
  setFloatValue(value: number): this {
    this.numericAtt.init(BigInt(NumericUtils.floatToSortableInt(value)), (this.valSize = 32), this.precisionStep, -this.precisionStep);
    return this;
  }

  override reset(): void {
    if (this.valSize === 0) throw new IllegalStateException("call set???Value() before usage");
    this.numericAtt.setShift(-this.precisionStep);
  }

  override incrementToken(): boolean {
    if (this.valSize === 0) throw new IllegalStateException("call set???Value() before usage");

    // this will only clear all other attributes in this TokenStream
    this.clearAttributes();

    const shift = this.numericAtt.incShift();
    this.typeAtt.setType(shift === 0 ? NumericTokenStream.TOKEN_TYPE_FULL_PREC : NumericTokenStream.TOKEN_TYPE_LOWER_PREC);
    this.posIncrAtt.setPositionIncrement(shift === 0 ? 1 : 0);
    return shift < this.valSize;
  }

  /** Returns the precision step. */
  getPrecisionStep(): number {
    return this.precisionStep;
  }

  override toString(): string {
    // We override default because it can throw cryptic "illegal shift value": 
    return "NumericTokenStream(precisionStep=" + this.precisionStep + " valueSize=" + this.numericAtt.getValueSize() + " shift=" + this.numericAtt.getShift() + ")";
  }
}
