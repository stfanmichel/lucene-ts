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

// Port of org.apache.lucene.util.automaton.Transition (Lucene 5.2.1).

/** Holds one transition from an {@link Automaton}. This is typically used temporarily when iterating through transitions by invoking {@link Automaton#initTransition} and {@link Automaton#getNextTransition}. */
export class Transition {
  /** Source state. */
  source = 0;

  /** Destination state. */
  dest = 0;

  /** Minimum accepted label (inclusive). */
  min = 0;

  /** Maximum accepted label (inclusive). */
  max = 0;

  /** @internal package-private in Java */
  transitionUpto = -1;

  toString(): string {
    return this.source + " --> " + this.dest + " " + String.fromCharCode(this.min & 0xffff) + "-" + String.fromCharCode(this.max & 0xffff);
  }
}
