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

// Minimal stand-in for org.apache.lucene.util.AttributeSource (Lucene 5.2.1).
//
// Not a faithful port: Java looks attribute implementations up by reflection on the attribute INTERFACE; here an
// attribute is identified by its class. It only provides what TermsEnum.attributes() / PostingsEnum.attributes()
// need until the analysis milestone (M7) ports AttributeSource, AttributeImpl and AttributeFactory for real.

/** Marker base class of attributes (org.apache.lucene.util.AttributeImpl, reduced). */
export abstract class AttributeImpl {}

/** A source of attributes, keyed by attribute class. */
export class AttributeSource {
  private readonly attributes = new Map<new () => AttributeImpl, AttributeImpl>();

  /** The attribute of class {@code cls}, created if absent. */
  addAttribute<T extends AttributeImpl>(cls: new () => T): T {
    let a = this.attributes.get(cls);
    if (a === undefined) {
      a = new cls();
      this.attributes.set(cls, a);
    }
    return a as T;
  }

  /** Whether an attribute of class {@code cls} is present. */
  hasAttribute(cls: new () => AttributeImpl): boolean {
    return this.attributes.has(cls);
  }

  /** The attribute of class {@code cls}, or null. */
  getAttribute<T extends AttributeImpl>(cls: new () => T): T | null {
    return (this.attributes.get(cls) as T | undefined) ?? null;
  }

  /** Whether any attribute is present. */
  hasAttributes(): boolean {
    return this.attributes.size > 0;
  }
}
