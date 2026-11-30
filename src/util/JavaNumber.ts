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

// Boxed java.lang.Number types (Byte, Short, Integer, Long, Float, Double) for APIs where Java relies on the runtime
// class of a Number (Field.numericValue(), stringValue(), setIntValue(), ...). TS numbers cannot tell an Integer
// from a Float, and the Java toString() differs (1.0 vs 1).
//
// Not a port of a Lucene class: a support type for the document package.

import { Double as JDouble, Float as JFloat, Long as JLong } from "./JavaNumbers.js";

const D2I_MAX = 2147483647;
const D2I_MIN = -2147483648;
const L_MAX = 9223372036854775807n;
const L_MIN = -9223372036854775808n;

/** (int) cast of a double/float */
function d2i(d: number): number {
  if (Number.isNaN(d)) return 0;
  if (d >= D2I_MAX) return D2I_MAX;
  if (d <= D2I_MIN) return D2I_MIN;
  return Math.trunc(d) | 0;
}

/** (long) cast of a double/float */
function d2l(d: number): bigint {
  if (Number.isNaN(d)) return 0n;
  if (d >= 9223372036854775807) return L_MAX;
  if (d <= -9223372036854775808) return L_MIN;
  return BigInt(Math.trunc(d));
}

/** java.lang.Number */
export abstract class JavaNumber {
  abstract intValue(): number;
  abstract longValue(): bigint;
  abstract floatValue(): number;
  abstract doubleValue(): number;
  byteValue(): number {
    return (this.intValue() << 24) >> 24;
  }
  shortValue(): number {
    return (this.intValue() << 16) >> 16;
  }
  /** Java's getClass().getSimpleName() */
  abstract simpleName(): string;
  abstract equals(other: unknown): boolean;
}

abstract class SmallInteger extends JavaNumber {
  constructor(readonly value: number) {
    super();
  }
  intValue(): number {
    return this.value;
  }
  longValue(): bigint {
    return BigInt(this.value);
  }
  floatValue(): number {
    return Math.fround(this.value);
  }
  doubleValue(): number {
    return this.value;
  }
  override toString(): string {
    return String(this.value);
  }
  equals(other: unknown): boolean {
    return other instanceof this.constructor && (other as SmallInteger).value === this.value;
  }
}

/** java.lang.Byte */
export class JByte extends SmallInteger {
  constructor(value: number) {
    super((value << 24) >> 24);
  }
  simpleName(): string {
    return "Byte";
  }
}

/** java.lang.Short */
export class JShort extends SmallInteger {
  constructor(value: number) {
    super((value << 16) >> 16);
  }
  simpleName(): string {
    return "Short";
  }
}

/** java.lang.Integer */
export class JInteger extends SmallInteger {
  constructor(value: number) {
    super(value | 0);
  }
  simpleName(): string {
    return "Integer";
  }
}

/** java.lang.Long */
export class JLongBox extends JavaNumber {
  readonly value: bigint;
  constructor(value: bigint) {
    super();
    this.value = BigInt.asIntN(64, value);
  }
  intValue(): number {
    return Number(BigInt.asIntN(32, this.value));
  }
  longValue(): bigint {
    return this.value;
  }
  floatValue(): number {
    return JLong.toFloat(this.value);
  }
  doubleValue(): number {
    return Number(this.value);
  }
  simpleName(): string {
    return "Long";
  }
  override toString(): string {
    return this.value.toString();
  }
  equals(other: unknown): boolean {
    return other instanceof JLongBox && other.value === this.value;
  }
}

/** java.lang.Float */
export class JFloatBox extends JavaNumber {
  readonly value: number;
  constructor(value: number) {
    super();
    this.value = Math.fround(value);
  }
  intValue(): number {
    return d2i(this.value);
  }
  longValue(): bigint {
    return d2l(this.value);
  }
  floatValue(): number {
    return this.value;
  }
  doubleValue(): number {
    return this.value;
  }
  simpleName(): string {
    return "Float";
  }
  override toString(): string {
    return JFloat.toString(this.value);
  }
  equals(other: unknown): boolean {
    return other instanceof JFloatBox && JFloat.floatToIntBits(other.value) === JFloat.floatToIntBits(this.value);
  }
}

/** java.lang.Double */
export class JDoubleBox extends JavaNumber {
  readonly value: number;
  constructor(value: number) {
    super();
    this.value = value;
  }
  intValue(): number {
    return d2i(this.value);
  }
  longValue(): bigint {
    return d2l(this.value);
  }
  floatValue(): number {
    return Math.fround(this.value);
  }
  doubleValue(): number {
    return this.value;
  }
  simpleName(): string {
    return "Double";
  }
  override toString(): string {
    return JDouble.toString(this.value);
  }
  equals(other: unknown): boolean {
    return other instanceof JDoubleBox && JDouble.doubleToLongBits(other.value) === JDouble.doubleToLongBits(this.value);
  }
}
