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

// Port of org.apache.lucene.analysis.tokenattributes.FlagsAttribute + FlagsAttributeImpl (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).

import { Attribute } from "../../util/Attribute.js";
import { AttributeFactory } from "../../util/AttributeFactory.js";
import { AttributeImpl } from "../../util/AttributeImpl.js";

/** This attribute can be used to pass different flags down the {@link Tokenizer} chain, e.g. from one TokenFilter to another one. */
export abstract class FlagsAttribute extends Attribute {
  /** Get the bitset for any bits that have been set. */
  abstract getFlags(): number;

  /** Set the flags to a new bitset. */
  abstract setFlags(flags: number): void;
}

/** Default implementation of {@link FlagsAttribute}. */
export class FlagsAttributeImpl extends AttributeImpl implements FlagsAttribute {
  static readonly attributeInterfaces = [FlagsAttribute];

  private flags = 0;

  getFlags(): number {
    return this.flags;
  }

  setFlags(flags: number): void {
    this.flags = flags | 0;
  }

  clear(): void {
    this.flags = 0;
  }

  override equals(other: unknown): boolean {
    if (this === other) {
      return true;
    }
    if (other instanceof FlagsAttributeImpl) {
      return other.flags === this.flags;
    }
    return false;
  }

  override hashCode(): number {
    return this.flags;
  }

  copyTo(target: AttributeImpl): void {
    (target as unknown as FlagsAttribute).setFlags(this.flags);
  }
}

AttributeFactory.registerDefaultImpl(FlagsAttribute, FlagsAttributeImpl);
