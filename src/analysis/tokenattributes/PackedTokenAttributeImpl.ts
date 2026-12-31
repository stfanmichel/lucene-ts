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

// Port of org.apache.lucene.analysis.tokenattributes.PackedTokenAttributeImpl (Lucene 5.2.1).

import { IllegalArgumentException } from "../../errors.js";
import type { AttributeClass } from "../../util/Attribute.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";
import type { AttributeReflector } from "../../util/AttributeReflector.js";
import { javaStringHashCode } from "../../util/JavaNumbers.js";
import { CharTermAttributeImpl } from "./CharTermAttribute.js";
import { OffsetAttribute } from "./OffsetAttribute.js";
import { PositionIncrementAttribute } from "./PositionIncrementAttribute.js";
import { PositionLengthAttribute } from "./PositionLengthAttribute.js";
import { TypeAttribute } from "./TypeAttribute.js";

/** Default implementation of the common attributes used by Lucene: CharTermAttribute, TypeAttribute, PositionIncrementAttribute, PositionLengthAttribute, OffsetAttribute */
export class PackedTokenAttributeImpl extends CharTermAttributeImpl implements TypeAttribute, PositionIncrementAttribute, PositionLengthAttribute, OffsetAttribute {
  static override readonly attributeInterfaces: AttributeClass[] = [TypeAttribute, PositionIncrementAttribute, PositionLengthAttribute, OffsetAttribute];

  private _startOffset = 0;
  private _endOffset = 0;
  private _type: string | null = TypeAttribute.DEFAULT_TYPE;
  private positionIncrement = 1;
  private positionLength = 1;

  /** Constructs the attribute implementation. */
  constructor() {
    super();
  }

  /** Set the position increment. The default value is one. */
  setPositionIncrement(positionIncrement: number): void {
    if (positionIncrement < 0) throw new IllegalArgumentException("Increment must be zero or greater: " + positionIncrement);
    this.positionIncrement = positionIncrement;
  }

  /** Returns the position increment of this Token. */
  getPositionIncrement(): number {
    return this.positionIncrement;
  }

  /** Set the position length of this Token. */
  setPositionLength(positionLength: number): void {
    this.positionLength = positionLength;
  }

  /** Returns the position length of this Token. */
  getPositionLength(): number {
    return this.positionLength;
  }

  /** Returns this Token's starting offset, the position of the first character corresponding to this token in the source text. */
  startOffset(): number {
    return this._startOffset;
  }

  /** Returns this Token's ending offset, one greater than the position of the last character corresponding to this token in the source text. */
  endOffset(): number {
    return this._endOffset;
  }

  /** Set the starting and ending offset. */
  setOffset(startOffset: number, endOffset: number): void {
    if (startOffset < 0 || endOffset < startOffset) {
      throw new IllegalArgumentException("startOffset must be non-negative, and endOffset must be >= startOffset, startOffset=" + startOffset + ",endOffset=" + endOffset);
    }
    this._startOffset = startOffset;
    this._endOffset = endOffset;
  }

  /** Returns this Token's lexical type. Defaults to "word". */
  type(): string {
    return this._type as string;
  }

  /** Set the lexical type. */
  setType(type: string): void {
    this._type = type;
  }

  /** Resets the attributes */
  override clear(): void {
    super.clear();
    this.positionIncrement = this.positionLength = 1;
    this._startOffset = this._endOffset = 0;
    this._type = TypeAttribute.DEFAULT_TYPE;
  }

  override clone(): PackedTokenAttributeImpl {
    return super.clone() as PackedTokenAttributeImpl;
  }

  override equals(obj: unknown): boolean {
    if (obj === this) return true;

    if (obj instanceof PackedTokenAttributeImpl) {
      const other = obj;
      return (
        this._startOffset === other._startOffset &&
        this._endOffset === other._endOffset &&
        this.positionIncrement === other.positionIncrement &&
        this.positionLength === other.positionLength &&
        (this._type === null ? other._type === null : this._type === other._type) &&
        super.equals(obj)
      );
    } else return false;
  }

  override hashCode(): number {
    let code = super.hashCode();
    code = (Math.imul(code, 31) + this._startOffset) | 0;
    code = (Math.imul(code, 31) + this._endOffset) | 0;
    code = (Math.imul(code, 31) + this.positionIncrement) | 0;
    code = (Math.imul(code, 31) + this.positionLength) | 0;
    if (this._type !== null) code = (Math.imul(code, 31) + javaStringHashCode(this._type)) | 0;
    return code;
  }

  override copyTo(target: AttributeImpl): void {
    if (target instanceof PackedTokenAttributeImpl) {
      const to = target;
      to.copyBuffer(this.buffer(), 0, this.length());
      to.positionIncrement = this.positionIncrement;
      to.positionLength = this.positionLength;
      to._startOffset = this._startOffset;
      to._endOffset = this._endOffset;
      to._type = this._type;
    } else {
      super.copyTo(target);
      (target as unknown as OffsetAttribute).setOffset(this._startOffset, this._endOffset);
      (target as unknown as PositionIncrementAttribute).setPositionIncrement(this.positionIncrement);
      (target as unknown as PositionLengthAttribute).setPositionLength(this.positionLength);
      (target as unknown as TypeAttribute).setType(this._type as string);
    }
  }

  override reflectWith(reflector: AttributeReflector): void {
    super.reflectWith(reflector);
    reflector.reflect(OffsetAttribute, "startOffset", this._startOffset);
    reflector.reflect(OffsetAttribute, "endOffset", this._endOffset);
    reflector.reflect(PositionIncrementAttribute, "positionIncrement", this.positionIncrement);
    reflector.reflect(PositionLengthAttribute, "positionLength", this.positionLength);
    reflector.reflect(TypeAttribute, "type", this._type);
  }
}
