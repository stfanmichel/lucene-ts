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

// Port of org.apache.lucene.util.AttributeSource (Lucene 5.2.1).
// Deviations: see Attribute.ts / AttributeImpl.ts (attribute interfaces are abstract classes used as map keys); getXIterator() methods
// return JS iterators; toString() uses the identity hash like Java.

import { IllegalArgumentException } from "../errors.js";
import type { Attribute, AttributeClass } from "./Attribute.js";
import { AttributeFactory } from "./AttributeFactory.js";
import { AttributeImpl, getAttributeInterfaces } from "./AttributeImpl.js";
import type { AttributeReflector } from "./AttributeReflector.js";
import { identityHashCode } from "./JavaObjects.js";

export { AttributeImpl } from "./AttributeImpl.js";
export { AttributeFactory } from "./AttributeFactory.js";
export type { Attribute, AttributeClass } from "./Attribute.js";
export type { AttributeReflector } from "./AttributeReflector.js";

type ImplCtor = new () => AttributeImpl;

/** This class holds the state of an AttributeSource. */
export class State {
  attribute!: AttributeImpl;
  next: State | null = null;

  clone(): State {
    const clone = new State();
    clone.attribute = this.attribute.clone();
    if (this.next !== null) {
      clone.next = this.next.clone();
    }
    return clone;
  }
}

/** An AttributeSource contains a list of different {@link AttributeImpl}s, and methods to add and get them. */
export class AttributeSource {
  static readonly State = State;

  private readonly attributes: Map<AttributeClass, AttributeImpl>;
  private readonly attributeImpls: Map<unknown, AttributeImpl>;
  private readonly currentState: Array<State | null>;
  private readonly factory: AttributeFactory;

  /** An AttributeSource using the default attribute factory {@link AttributeFactory#DEFAULT_ATTRIBUTE_FACTORY}. */
  constructor();
  /** An AttributeSource that uses the same attributes as the supplied one. */
  constructor(input: AttributeSource);
  /** An AttributeSource using the supplied {@link AttributeFactory} for creating new {@link Attribute} instances. */
  constructor(factory: AttributeFactory);
  constructor(arg?: AttributeSource | AttributeFactory) {
    if (arg instanceof AttributeSource) {
      this.attributes = arg.attributes;
      this.attributeImpls = arg.attributeImpls;
      this.currentState = arg.currentState;
      this.factory = arg.factory;
    } else if (arg === undefined) {
      this.attributes = new Map();
      this.attributeImpls = new Map();
      this.currentState = [null];
      this.factory = AttributeFactory.DEFAULT_ATTRIBUTE_FACTORY;
    } else if (arg === null) {
      throw new IllegalArgumentException("input AttributeSource must not be null");
    } else {
      this.attributes = new Map();
      this.attributeImpls = new Map();
      this.currentState = [null];
      this.factory = arg;
    }
  }

  /** returns the used AttributeFactory. */
  getAttributeFactory(): AttributeFactory {
    return this.factory;
  }

  /** Returns a new iterator over the attribute classes (the Attribute interfaces) of this source. */
  getAttributeClassesIterator(): IterableIterator<AttributeClass> {
    return this.attributes.keys();
  }

  /** Returns a new iterator over all the attribute implementations in the current state. */
  *getAttributeImplsIterator(): IterableIterator<AttributeImpl> {
    for (let state = this.getCurrentState(); state !== null; state = state.next) {
      yield state.attribute;
    }
  }

  /** Expert: Adds a custom AttributeImpl instance with one or more Attribute interfaces. */
  addAttributeImpl(att: AttributeImpl): void {
    const clazz = att.constructor;
    if (this.attributeImpls.has(clazz)) return;

    // add all interfaces of this AttributeImpl to the maps
    for (const curInterface of getAttributeInterfaces(clazz as ImplCtor)) {
      // Attribute is a superclass of this interface
      if (!this.attributes.has(curInterface)) {
        // invalidate state to force recomputation in captureState()
        this.currentState[0] = null;
        this.attributes.set(curInterface, att);
        this.attributeImpls.set(clazz, att);
      }
    }
  }

  /** The caller must pass in a Class&lt;? extends Attribute&gt; value. This method first checks if an instance of that class is already in this AttributeSource and returns it. Otherwise a new instance is created, added to this AttributeSource and returned. */
  addAttribute<T>(attClass: abstract new (...args: never[]) => T): T {
    let attImpl = this.attributes.get(attClass as AttributeClass);
    if (attImpl === undefined) {
      if (typeof attClass !== "function") {
        throw new IllegalArgumentException("addAttribute() only accepts an attribute class, but " + String(attClass) + " does not fulfil this contract.");
      }
      attImpl = this.factory.createAttributeInstance(attClass as AttributeClass);
      this.addAttributeImpl(attImpl);
    }
    return attImpl as unknown as T;
  }

  /** Returns true, iff this AttributeSource has any attributes */
  hasAttributes(): boolean {
    return this.attributes.size > 0;
  }

  /** The caller must pass in a Class&lt;? extends Attribute&gt; value. Returns true, iff this AttributeSource contains the passed-in Attribute. */
  hasAttribute(attClass: abstract new (...args: never[]) => unknown): boolean {
    return this.attributes.has(attClass as AttributeClass);
  }

  /** Returns the instance of the passed in Attribute contained in this AttributeSource; null if the attribute is not present. (Java throws IllegalArgumentException from its documentation, but returns null from attClass.cast(null).) */
  getAttribute<T>(attClass: abstract new (...args: never[]) => T): T | null {
    return (this.attributes.get(attClass as AttributeClass) as unknown as T | undefined) ?? null;
  }

  private getCurrentState(): State | null {
    let s = this.currentState[0] ?? null;
    if (s !== null || !this.hasAttributes()) {
      return s;
    }
    let c: State = (s = this.currentState[0] = new State());
    const it = this.attributeImpls.values();
    c.attribute = it.next().value as AttributeImpl;
    for (let n = it.next(); !n.done; n = it.next()) {
      c.next = new State();
      c = c.next;
      c.attribute = n.value;
    }
    return s;
  }

  /** Resets all Attributes in this AttributeSource by calling {@link AttributeImpl#clear()} on each Attribute implementation. */
  clearAttributes(): void {
    for (let state = this.getCurrentState(); state !== null; state = state.next) {
      state.attribute.clear();
    }
  }

  /** Captures the state of all Attributes. The return value can be passed to {@link #restoreState} to restore the state of this or another AttributeSource. */
  captureState(): State | null {
    const state = this.getCurrentState();
    return state === null ? null : state.clone();
  }

  /** Restores this state by copying the values of all attribute implementations that this state contains into the attributes implementations of the targetStream. */
  restoreState(state: State | null): void {
    if (state === null) return;

    do {
      const targetImpl = this.attributeImpls.get(state.attribute.constructor);
      if (targetImpl === undefined) {
        throw new IllegalArgumentException("State contains AttributeImpl of type " + state.attribute.constructor.name + " that is not in in this AttributeSource");
      }
      state.attribute.copyTo(targetImpl);
      state = state.next as State;
    } while (state !== null);
  }

  hashCode(): number {
    let code = 0;
    for (let state = this.getCurrentState(); state !== null; state = state.next) {
      code = (Math.imul(code, 31) + state.attribute.hashCode()) | 0;
    }
    return code;
  }

  equals(obj: unknown): boolean {
    if (obj === this) {
      return true;
    }

    if (obj instanceof AttributeSource) {
      const other = obj;

      if (this.hasAttributes()) {
        if (!other.hasAttributes()) {
          return false;
        }

        if (this.attributeImpls.size !== other.attributeImpls.size) {
          return false;
        }

        // it is only equal if all attribute impls are the same in the same order
        let thisState = this.getCurrentState();
        let otherState = other.getCurrentState();
        while (thisState !== null && otherState !== null) {
          if (otherState.attribute.constructor !== thisState.attribute.constructor || !otherState.attribute.equals(thisState.attribute)) {
            return false;
          }
          thisState = thisState.next;
          otherState = otherState.next;
        }
        return true;
      } else {
        return !other.hasAttributes();
      }
    } else return false;
  }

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

  /** This method is for introspection of attributes, it should simply add the key/values this AttributeSource holds to the given {@link AttributeReflector}. */
  reflectWith(reflector: AttributeReflector): void {
    for (let state = this.getCurrentState(); state !== null; state = state.next) {
      state.attribute.reflectWith(reflector);
    }
  }

  /** Performs a clone of all {@link AttributeImpl} instances returned in a new {@code AttributeSource} instance. */
  cloneAttributes(): AttributeSource {
    const clone = new AttributeSource(this.factory);

    if (this.hasAttributes()) {
      // first clone the impls
      for (let state = this.getCurrentState(); state !== null; state = state.next) {
        clone.attributeImpls.set(state.attribute.constructor, state.attribute.clone());
      }

      // now the interfaces
      for (const [k, v] of this.attributes) {
        clone.attributes.set(k, clone.attributeImpls.get(v.constructor)!);
      }
    }

    return clone;
  }

  /** Copies the contents of this {@code AttributeSource} to the given target {@code AttributeSource}. */
  copyTo(target: AttributeSource): void {
    for (let state = this.getCurrentState(); state !== null; state = state.next) {
      const targetImpl = target.attributeImpls.get(state.attribute.constructor);
      if (targetImpl === undefined) {
        throw new IllegalArgumentException("This AttributeSource contains AttributeImpl of type " + state.attribute.constructor.name + " that is not in the target");
      }
      state.attribute.copyTo(targetImpl);
    }
  }

  /** Returns a string consisting of the class's simple name, the hex representation of the identity hash code, and the current reflection of all attributes. */
  toString(): string {
    return this.constructor.name + "@" + (identityHashCode(this) >>> 0).toString(16) + " " + this.reflectAsString(false);
  }

  /** @internal */
  static getAttributeInterfaces(clazz: abstract new () => AttributeImpl): AttributeClass[] {
    return getAttributeInterfaces(clazz);
  }
}
