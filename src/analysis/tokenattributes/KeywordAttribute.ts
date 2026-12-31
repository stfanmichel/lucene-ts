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

// Port of org.apache.lucene.analysis.tokenattributes.KeywordAttribute + KeywordAttributeImpl (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).

import { Attribute } from "../../util/Attribute.js";
import { AttributeFactory } from "../../util/AttributeFactory.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";

/** This attribute can be used to mark a token as a keyword. Keyword aware {@link TokenStream}s can decide to modify a token based on the return value of {@link #isKeyword()} if the token is modified. */
export abstract class KeywordAttribute extends Attribute {
  /** Returns true if the current token is a keyword, otherwise false */
  abstract isKeyword(): boolean;

  /** Marks the current token as keyword if set to true. */
  abstract setKeyword(isKeyword: boolean): void;
}

/** Default implementation of {@link KeywordAttribute}. */
export class KeywordAttributeImpl extends AttributeImpl implements KeywordAttribute {
  static readonly attributeInterfaces = [KeywordAttribute];

  private keyword = false;

  clear(): void {
    this.keyword = false;
  }

  copyTo(target: AttributeImpl): void {
    (target as unknown as KeywordAttribute).setKeyword(this.keyword);
  }

  override hashCode(): number {
    return this.keyword ? 31 : 37;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined || (obj as object).constructor !== this.constructor) return false;
    return this.keyword === (obj as KeywordAttributeImpl).keyword;
  }

  isKeyword(): boolean {
    return this.keyword;
  }

  setKeyword(isKeyword: boolean): void {
    this.keyword = isKeyword;
  }
}

AttributeFactory.registerDefaultImpl(KeywordAttribute, KeywordAttributeImpl);
