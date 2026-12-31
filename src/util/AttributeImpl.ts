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

// Port of org.apache.lucene.util.AttributeImpl (Lucene 5.2.1).
// Deviations: the Attribute interfaces an implementation provides are listed in its static `attributeInterfaces` array (Java finds
// them by reflection); an implementation that declares none is its own (only) interface, which is how attributes of the earlier,
// class-keyed stand-in (BoostAttribute...) keep working. The default reflectWith() reflects the own enumerable instance fields.
// clone() is a shallow copy.

import { UnsupportedOperationException } from "../errors.js";
import type { Attribute, AttributeClass } from "./Attribute.js";
import type { AttributeReflector } from "./AttributeReflector.js";
import { identityHashCode } from "./JavaObjects.js";

/** Base class for Attributes that can be added to a {@link AttributeSource}. */
export abstract class AttributeImpl implements Attribute {
  /** Clears the values in this AttributeImpl and resets it to its default value. */
  abstract clear(): void;

  /** This method returns the current attribute values as a string in the following format by calling the {@link #reflectWith(AttributeReflector)} method. */
  reflectAsString(prependAttClass: boolean): string {
    let buffer = "";
    this.reflectWith({
      reflect(attClass: AttributeClass, key: string, value: unknown): void {
        if (buffer.length > 0) {
          buffer += ",";
        }
        if (prependAttClass) {
          buffer += attClass.name + "#";
        }
        buffer += key + "=" + (value === null || value === undefined ? "null" : String(value));
      },
    });
    return buffer;
  }

  /** This method is for introspection of attributes, it should simply add the key/values this attribute holds to the given {@link AttributeReflector}. */
  reflectWith(reflector: AttributeReflector): void {
    const clazz = this.constructor as new () => AttributeImpl;
    const interfaces = getAttributeInterfaces(clazz);
    if (interfaces.length !== 1) {
      throw new UnsupportedOperationException(clazz.name + " implements more than one Attribute interface, the default reflectWith() implementation cannot handle this.");
    }
    const interf = interfaces[0]!;
    for (const key of Object.keys(this)) {
      reflector.reflect(interf, key, (this as unknown as Record<string, unknown>)[key]);
    }
  }

  /** Copies the values from this Attribute into the passed-in target attribute. */
  abstract copyTo(target: AttributeImpl): void;

  /** In most cases the clone is, and should be, deep in order to be able to properly capture the state of all attributes. */
  clone(): AttributeImpl {
    return Object.assign(Object.create(Object.getPrototypeOf(this) as object) as AttributeImpl, this);
  }

  equals(o: unknown): boolean {
    return this === o;
  }

  hashCode(): number {
    return identityHashCode(this);
  }
}

const implInterfaces = new Map<unknown, AttributeClass[]>();

/** The Attribute interfaces implemented by the class (most derived class first, then its superclasses). @internal */
export function getAttributeInterfaces(clazz: abstract new () => AttributeImpl): AttributeClass[] {
  let result = implInterfaces.get(clazz);
  if (result === undefined) {
    const set = new Set<AttributeClass>();
    let c: unknown = clazz;
    while (typeof c === "function" && c !== AttributeImpl) {
      if (Object.prototype.hasOwnProperty.call(c, "attributeInterfaces")) {
        for (const i of (c as unknown as { attributeInterfaces: AttributeClass[] }).attributeInterfaces) set.add(i);
      }
      c = Object.getPrototypeOf(c);
    }
    result = set.size > 0 ? [...set] : [clazz as unknown as AttributeClass];
    implInterfaces.set(clazz, result);
  }
  return result;
}
