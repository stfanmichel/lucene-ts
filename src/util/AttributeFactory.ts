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

// Port of org.apache.lucene.util.AttributeFactory (Lucene 5.2.1).
// Deviation: the default factory cannot find "<Interface>Impl" by reflection; implementations register themselves with
// AttributeFactory.registerDefaultImpl(Interface, Impl) next to their declaration. A class that is itself a concrete AttributeImpl
// (used as its own interface) is simply instantiated.

import { IllegalArgumentException } from "../errors.js";
import type { AttributeClass } from "./Attribute.js";
import { AttributeImpl } from "./AttributeImpl.js";

type ImplCtor = new () => AttributeImpl;

/** An AttributeFactory creates instances of {@link AttributeImpl}s. */
export abstract class AttributeFactory {
  /** returns an {@link AttributeImpl} for the supplied {@link Attribute} interface class. */
  abstract createAttributeInstance(attClass: AttributeClass): AttributeImpl;

  /** Registers the default implementation of an Attribute interface (replaces Java's "<Interface>Impl" naming convention). */
  static registerDefaultImpl(attClass: AttributeClass, impl: ImplCtor): void {
    registry.set(attClass, impl);
  }

  /** Returns an AttributeFactory returning an instance of the given <code>clazz</code> for the attributes it implements and for all other attributes calls the given delegate factory. */
  static getStaticImplementation(delegate: AttributeFactory, clazz: ImplCtor): AttributeFactory {
    return new (class extends StaticImplementationAttributeFactory<AttributeImpl> {
      protected createInstance(): AttributeImpl {
        return new clazz();
      }
    })(delegate, clazz);
  }

  /** This is the default factory that creates {@link AttributeImpl}s using the registered implementation of the attribute interface. */
  static readonly DEFAULT_ATTRIBUTE_FACTORY: AttributeFactory = new (class extends AttributeFactory {
    createAttributeInstance(attClass: AttributeClass): AttributeImpl {
      const impl = registry.get(attClass);
      if (impl !== undefined) {
        return new impl();
      }
      if (attClass.prototype instanceof AttributeImpl) {
        return new (attClass as unknown as ImplCtor)();
      }
      throw new IllegalArgumentException("Cannot find implementing class for: " + attClass.name);
    }
  })();

  equals(other: unknown): boolean {
    return this === other;
  }
}

const registry = new Map<AttributeClass, ImplCtor>();

/** Expert: AttributeFactory returning an instance of the given <code>clazz</code> for the attributes it implements. For all other attributes it calls the given delegate factory as fallback. */
export abstract class StaticImplementationAttributeFactory<A extends AttributeImpl> extends AttributeFactory {
  private readonly delegate: AttributeFactory;
  private readonly clazz: ImplCtor;

  constructor(delegate: AttributeFactory, clazz: ImplCtor) {
    super();
    this.delegate = delegate;
    this.clazz = clazz;
  }

  createAttributeInstance(attClass: AttributeClass): AttributeImpl {
    return attClass === (this.clazz as unknown) || (this.clazz.prototype instanceof (attClass as unknown as ImplCtor) as boolean) || isInterfaceOf(attClass, this.clazz)
      ? this.createInstance()
      : this.delegate.createAttributeInstance(attClass);
  }

  /** Creates an instance of {@code A}. */
  protected abstract createInstance(): A;

  override equals(other: unknown): boolean {
    if (this === other) return true;
    if (other === null || other === undefined || (other as object).constructor !== this.constructor) return false;
    const af = other as StaticImplementationAttributeFactory<AttributeImpl>;
    return this.delegate.equals(af.delegate) && this.clazz === af.clazz;
  }
}

function isInterfaceOf(attClass: AttributeClass, clazz: ImplCtor): boolean {
  let c: unknown = clazz;
  while (typeof c === "function") {
    const decl = Object.prototype.hasOwnProperty.call(c, "attributeInterfaces") ? (c as unknown as { attributeInterfaces: AttributeClass[] }).attributeInterfaces : [];
    if (decl.includes(attClass)) return true;
    c = Object.getPrototypeOf(c);
  }
  return false;
}
