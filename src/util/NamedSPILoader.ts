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

// Port of org.apache.lucene.util.NamedSPILoader (Lucene 5.2.1).
//
// Deviation: Java discovers implementations with java.util.ServiceLoader (META-INF/services). There is no class
// loader here: implementations are registered explicitly with {@link register} (see codecs/DefaultCodecs.ts).

import { IllegalArgumentException } from "../errors.js";

/** Interface to support {@link NamedSPILoader#lookup} by name. */
export interface NamedSPI {
  getName(): string;
}

/** Helper class for loading named SPIs from explicit registrations. */
export class NamedSPILoader<S extends NamedSPI> implements Iterable<S> {
  private services: Map<string, S> = new Map();
  private readonly clazzName: string;

  /** @param clazzName the Java class name of the service type, used only in error messages */
  constructor(clazzName: string) {
    this.clazzName = clazzName;
  }

  /** Registers a service instance (ignored when a service with the same name is already registered, like reload). */
  register(service: S): void {
    const name = service.getName();
    if (!this.services.has(name)) {
      NamedSPILoader.checkServiceName(name);
      this.services.set(name, service);
    }
  }

  static checkServiceName(name: string): void {
    // based on harmony charset.java
    if (name.length >= 128) {
      throw new IllegalArgumentException("Illegal service name: '" + name + "' is too long (must be < 128 chars).");
    }
    for (let i = 0, len = name.length; i < len; i++) {
      const c = name.charCodeAt(i);
      if (!NamedSPILoader.isLetterOrDigit(c)) {
        throw new IllegalArgumentException("Illegal service name: '" + name + "' must be simple ascii alphanumeric.");
      }
    }
  }

  /** Returns true if the ASCII char code is a letter or digit. */
  private static isLetterOrDigit(c: number): boolean {
    return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57);
  }

  lookup(name: string): S {
    const service = this.services.get(name);
    if (service !== undefined) return service;
    throw new IllegalArgumentException(
      "An SPI class of type " + this.clazzName + " with name '" + name + "' does not exist." +
        "  You need to add the corresponding JAR file supporting this SPI to your classpath." +
        "  The current classpath supports the following names: " + NamedSPILoader.setToString(this.availableServices()),
    );
  }

  availableServices(): ReadonlySet<string> {
    return new Set(this.services.keys());
  }

  [Symbol.iterator](): Iterator<S> {
    return this.services.values();
  }

  /** java.util.AbstractCollection#toString for a set of strings, e.g. "[a, b]". */
  private static setToString(s: ReadonlySet<string>): string {
    return "[" + Array.from(s).join(", ") + "]";
  }
}
