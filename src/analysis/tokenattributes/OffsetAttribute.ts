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

// Port of org.apache.lucene.analysis.tokenattributes.OffsetAttribute + OffsetAttributeImpl (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).

import { IllegalArgumentException } from "../../errors.js";
import { Attribute } from "../../util/Attribute.js";
import { AttributeFactory } from "../../util/AttributeFactory.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";

/** The start and end character offset of a Token. */
export abstract class OffsetAttribute extends Attribute {
  /** Returns this Token's starting offset, the position of the first character corresponding to this token in the source text. */
  abstract startOffset(): number;

  /** Set the starting and ending offset. */
  abstract setOffset(startOffset: number, endOffset: number): void;

  /** Returns this Token's ending offset, one greater than the position of the last character corresponding to this token in the source text. */
  abstract endOffset(): number;
}

/** Default implementation of {@link OffsetAttribute}. */
export class OffsetAttributeImpl extends AttributeImpl implements OffsetAttribute {
  static readonly attributeInterfaces = [OffsetAttribute];

  private _startOffset = 0;
  private _endOffset = 0;

  startOffset(): number {
    return this._startOffset;
  }

  setOffset(startOffset: number, endOffset: number): void {
    // TODO: we could assert that this is set-once, ie, current values are -1? Very few token filters should change offsets once set by the tokenizer...
    if (startOffset < 0 || endOffset < startOffset) {
      throw new IllegalArgumentException("startOffset must be non-negative, and endOffset must be >= startOffset, startOffset=" + startOffset + ",endOffset=" + endOffset);
    }
    this._startOffset = startOffset;
    this._endOffset = endOffset;
  }

  endOffset(): number {
    return this._endOffset;
  }

  clear(): void {
    // TODO: we could use -1 as default here? Then we can assert in setOffset...
    this._startOffset = 0;
    this._endOffset = 0;
  }

  override equals(other: unknown): boolean {
    if (other === this) {
      return true;
    }
    if (other instanceof OffsetAttributeImpl) {
      return other._startOffset === this._startOffset && other._endOffset === this._endOffset;
    }
    return false;
  }

  override hashCode(): number {
    let code = this._startOffset;
    code = (Math.imul(code, 31) + this._endOffset) | 0;
    return code;
  }

  copyTo(target: AttributeImpl): void {
    (target as unknown as OffsetAttribute).setOffset(this._startOffset, this._endOffset);
  }

  override reflectWith(reflector: { reflect(attClass: abstract new () => unknown, key: string, value: unknown): void }): void {
    reflector.reflect(OffsetAttribute, "startOffset", this._startOffset);
    reflector.reflect(OffsetAttribute, "endOffset", this._endOffset);
  }
}

AttributeFactory.registerDefaultImpl(OffsetAttribute, OffsetAttributeImpl);
