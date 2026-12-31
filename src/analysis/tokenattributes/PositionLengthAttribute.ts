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

// Port of org.apache.lucene.analysis.tokenattributes.PositionLengthAttribute + PositionLengthAttributeImpl (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).

import { IllegalArgumentException } from "../../errors.js";
import { Attribute } from "../../util/Attribute.js";
import { AttributeFactory } from "../../util/AttributeFactory.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";

/** Determines how many positions this token spans. */
export abstract class PositionLengthAttribute extends Attribute {
  /** Set the position length of this Token. */
  abstract setPositionLength(positionLength: number): void;

  /** Returns the position length of this Token. */
  abstract getPositionLength(): number;
}

/** Default implementation of {@link PositionLengthAttribute}. */
export class PositionLengthAttributeImpl extends AttributeImpl implements PositionLengthAttribute {
  static readonly attributeInterfaces = [PositionLengthAttribute];

  private positionLength = 1;

  setPositionLength(positionLength: number): void {
    if (positionLength < 1) {
      throw new IllegalArgumentException("Position length must be 1 or greater: got " + positionLength);
    }
    this.positionLength = positionLength;
  }

  getPositionLength(): number {
    return this.positionLength;
  }

  clear(): void {
    this.positionLength = 1;
  }

  override equals(other: unknown): boolean {
    if (other === this) {
      return true;
    }
    if (other instanceof PositionLengthAttributeImpl) {
      return this.positionLength === other.positionLength;
    }
    return false;
  }

  override hashCode(): number {
    return this.positionLength;
  }

  copyTo(target: AttributeImpl): void {
    (target as unknown as PositionLengthAttribute).setPositionLength(this.positionLength);
  }
}

AttributeFactory.registerDefaultImpl(PositionLengthAttribute, PositionLengthAttributeImpl);
