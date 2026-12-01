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

// Port of org.apache.lucene.index.TermState (Lucene 5.2.1).
// Deviation: Java's Object.clone() (shallow copy) becomes a copy of the own enumerable fields on a prototype-preserving
// object; subclasses with mutable nested objects override clone() as in Java.

/**
 * Encapsulates all required internal state to position the associated {@link TermsEnum} without re-seeking.
 * @lucene.experimental
 */
export abstract class TermState {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Copies the content of the given {@link TermState} to this instance */
  abstract copyFrom(other: TermState): void;

  /** Shallow copy (Object.clone()). */
  clone(): TermState {
    return Object.assign(Object.create(Object.getPrototypeOf(this)) as TermState, this);
  }

  /**
   * Returns true if this term is real (in the dictionary), or false if it's something like a synthetic term
   * @lucene.internal
   */
  isRealTerm(): boolean {
    return true;
  }

  toString(): string {
    return "TermState";
  }
}
