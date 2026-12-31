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

// Port of org.apache.lucene.analysis.tokenattributes.PayloadAttribute + PayloadAttributeImpl (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).

import { Attribute } from "../../util/Attribute.js";
import { AttributeFactory } from "../../util/AttributeFactory.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";
import { BytesRef } from "../../util/BytesRef.js";

/** The payload of a Token. */
export abstract class PayloadAttribute extends Attribute {
  /** Returns this Token's payload. */
  abstract getPayload(): BytesRef | null;

  /** Sets this Token's payload. */
  abstract setPayload(payload: BytesRef | null): void;
}

/** Default implementation of {@link PayloadAttribute}. */
export class PayloadAttributeImpl extends AttributeImpl implements PayloadAttribute {
  static readonly attributeInterfaces = [PayloadAttribute];

  private payload: BytesRef | null;

  /** Initialize this attribute with no payload (or the given one). */
  constructor(payload: BytesRef | null = null) {
    super();
    this.payload = payload;
  }

  getPayload(): BytesRef | null {
    return this.payload;
  }

  setPayload(payload: BytesRef | null): void {
    this.payload = payload;
  }

  clear(): void {
    this.payload = null;
  }

  override clone(): PayloadAttributeImpl {
    const clone = super.clone() as PayloadAttributeImpl;
    if (this.payload !== null) {
      clone.payload = BytesRef.deepCopyOf(this.payload);
    }
    return clone;
  }

  override equals(other: unknown): boolean {
    if (other === this) {
      return true;
    }
    if (other instanceof PayloadAttributeImpl) {
      if (other.payload === null || this.payload === null) {
        return other.payload === null && this.payload === null;
      }
      return other.payload.equals(this.payload);
    }
    return false;
  }

  override hashCode(): number {
    return this.payload === null ? 0 : this.payload.hashCode();
  }

  copyTo(target: AttributeImpl): void {
    (target as unknown as PayloadAttribute).setPayload(this.payload === null ? null : BytesRef.deepCopyOf(this.payload));
  }
}

AttributeFactory.registerDefaultImpl(PayloadAttribute, PayloadAttributeImpl);
