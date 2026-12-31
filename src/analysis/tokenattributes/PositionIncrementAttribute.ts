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

// Port of org.apache.lucene.analysis.tokenattributes.PositionIncrementAttribute + PositionIncrementAttributeImpl (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).

import { IllegalArgumentException } from "../../errors.js";
import { Attribute } from "../../util/Attribute.js";
import { AttributeFactory } from "../../util/AttributeFactory.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";

/** Determines the position of this token relative to the previous Token in a TokenStream, used in phrase searching. */
export abstract class PositionIncrementAttribute extends Attribute {
  /** Set the position increment. The default value is one. */
  abstract setPositionIncrement(positionIncrement: number): void;

  /** Returns the position increment of this Token. */
  abstract getPositionIncrement(): number;
}

/** Default implementation of {@link PositionIncrementAttribute}. */
export class PositionIncrementAttributeImpl extends AttributeImpl implements PositionIncrementAttribute {
  static readonly attributeInterfaces = [PositionIncrementAttribute];

  private positionIncrement = 1;

  setPositionIncrement(positionIncrement: number): void {
    if (positionIncrement < 0) {
      throw new IllegalArgumentException("Increment must be zero or greater: got " + positionIncrement);
    }
    this.positionIncrement = positionIncrement;
  }

  getPositionIncrement(): number {
    return this.positionIncrement;
  }

  clear(): void {
    this.positionIncrement = 1;
  }

  override equals(other: unknown): boolean {
    if (other === this) {
      return true;
    }
    if (other instanceof PositionIncrementAttributeImpl) {
      return this.positionIncrement === other.positionIncrement;
    }
    return false;
  }

  override hashCode(): number {
    return this.positionIncrement;
  }

  copyTo(target: AttributeImpl): void {
    (target as unknown as PositionIncrementAttribute).setPositionIncrement(this.positionIncrement);
  }
}

AttributeFactory.registerDefaultImpl(PositionIncrementAttribute, PositionIncrementAttributeImpl);
