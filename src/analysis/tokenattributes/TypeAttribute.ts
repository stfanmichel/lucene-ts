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

// Port of org.apache.lucene.analysis.tokenattributes.TypeAttribute + TypeAttributeImpl (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).

import { Attribute } from "../../util/Attribute.js";
import { AttributeFactory } from "../../util/AttributeFactory.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";
import { javaStringHashCode } from "../../util/JavaNumbers.js";

/** A Token's lexical type. The Default value is "word". */
export abstract class TypeAttribute extends Attribute {
  /** the default type */
  static readonly DEFAULT_TYPE = "word";

  /** Returns this Token's lexical type. Defaults to "word". */
  abstract type(): string;

  /** Set the lexical type. */
  abstract setType(type: string): void;
}

/** Default implementation of {@link TypeAttribute}. */
export class TypeAttributeImpl extends AttributeImpl implements TypeAttribute {
  static readonly attributeInterfaces = [TypeAttribute];

  private _type: string | null;

  /** Initialize this attribute with {@link TypeAttribute#DEFAULT_TYPE} (or the given type) */
  constructor(type: string | null = TypeAttribute.DEFAULT_TYPE) {
    super();
    this._type = type;
  }

  type(): string {
    return this._type as string;
  }

  setType(type: string): void {
    this._type = type;
  }

  clear(): void {
    this._type = TypeAttribute.DEFAULT_TYPE;
  }

  override equals(other: unknown): boolean {
    if (other === this) {
      return true;
    }
    if (other instanceof TypeAttributeImpl) {
      return this._type === null ? other._type === null : this._type === other._type;
    }
    return false;
  }

  override hashCode(): number {
    return this._type === null ? 0 : javaStringHashCode(this._type);
  }

  copyTo(target: AttributeImpl): void {
    (target as unknown as TypeAttribute).setType(this._type as string);
  }
}

AttributeFactory.registerDefaultImpl(TypeAttribute, TypeAttributeImpl);
