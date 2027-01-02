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

// Port of org.apache.lucene.analysis.Token (Lucene 5.2.1, deprecated in Java).
// Deviations: CharSequence is a string; clone() relies on AttributeImpl's shallow clone then deep-copies the payload.

import { AttributeFactory } from "../util/AttributeFactory.js";
import type { AttributeImpl } from "../util/AttributeImpl.js";
import type { AttributeClass } from "../util/Attribute.js";
import type { AttributeReflector } from "../util/AttributeReflector.js";
import type { BytesRef } from "../util/BytesRef.js";
import { FlagsAttribute } from "./tokenattributes/FlagsAttribute.js";
import { PackedTokenAttributeImpl } from "./tokenattributes/PackedTokenAttributeImpl.js";
import { PayloadAttribute } from "./tokenattributes/PayloadAttribute.js";

/** A Token is an occurrence of a term from the text of a field. It consists of a term's text, the start and end offset of the term in the text of the field, a type string, a position increment, flags and a payload. @deprecated Use the attributes directly. */
export class Token extends PackedTokenAttributeImpl implements FlagsAttribute, PayloadAttribute {
  static override readonly attributeInterfaces: AttributeClass[] = [
    ...PackedTokenAttributeImpl.attributeInterfaces,
    FlagsAttribute,
    PayloadAttribute,
  ];

  private flags = 0;
  private payload: BytesRef | null = null;

  /** Constructs a Token will null text (no args), or with the given term text and start/end offsets. */
  constructor(text?: string, start?: number, end?: number) {
    super();
    if (text !== undefined) {
      this.append(text);
      this.setOffset(start!, end!);
    }
  }

  /** {@inheritDoc FlagsAttribute} */
  getFlags(): number {
    return this.flags;
  }

  /** {@inheritDoc FlagsAttribute} */
  setFlags(flags: number): void {
    this.flags = flags;
  }

  /** {@inheritDoc PayloadAttribute} */
  getPayload(): BytesRef | null {
    return this.payload;
  }

  /** {@inheritDoc PayloadAttribute} */
  setPayload(payload: BytesRef | null): void {
    this.payload = payload;
  }

  /** Resets the term text, payload, flags, positionIncrement, startOffset, endOffset and token type to default. */
  override clear(): void {
    super.clear();
    this.flags = 0;
    this.payload = null;
  }

  override equals(obj: unknown): boolean {
    if (obj === this) return true;
    if (obj instanceof Token) {
      const other = obj;
      return this.flags === other.flags && (this.payload === null ? other.payload === null : this.payload.equals(other.payload)) && super.equals(obj);
    }
    return false;
  }

  override hashCode(): number {
    let code = super.hashCode();
    code = (Math.imul(code, 31) + this.flags) | 0;
    if (this.payload !== null) code = (Math.imul(code, 31) + this.payload.hashCode()) | 0;
    return code;
  }

  override clone(): Token {
    const t = super.clone() as Token;
    // Do a deep clone
    if (this.payload !== null) t.payload = this.payload.clone();
    return t;
  }

  /** Shorthand for calling {@link #clear}, {@link #append(CharSequence)}, {@link #setOffset}, {@link #setType} (or copies the prototype when given a Token). */
  reinit(prototype: Token): void {
    // this is a bad hack to emulate no cloning of payload!
    prototype.copyToWithoutPayloadClone(this);
  }

  private copyToWithoutPayloadClone(target: AttributeImpl): void {
    super.copyTo(target);
    (target as unknown as FlagsAttribute).setFlags(this.flags);
    (target as unknown as PayloadAttribute).setPayload(this.payload);
  }

  override copyTo(target: AttributeImpl): void {
    super.copyTo(target);
    (target as unknown as FlagsAttribute).setFlags(this.flags);
    (target as unknown as PayloadAttribute).setPayload(this.payload === null ? null : this.payload.clone());
  }

  override reflectWith(reflector: AttributeReflector): void {
    super.reflectWith(reflector);
    reflector.reflect(FlagsAttribute, "flags", this.flags);
    reflector.reflect(PayloadAttribute, "payload", this.payload);
  }

  /** Convenience factory that returns Token as implementation for the basic attributes and return the default impl (with "Impl" appended) for all other attributes. */
  static readonly TOKEN_ATTRIBUTE_FACTORY: AttributeFactory = AttributeFactory.getStaticImplementation(AttributeFactory.DEFAULT_ATTRIBUTE_FACTORY, Token);
}
