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

// Port of org.apache.lucene.util.automaton.TooComplexToDeterminizeException (Lucene 5.2.1).

import { RuntimeException } from "../../errors.js";
import type { Automaton } from "./Automaton.js";
import type { RegExp } from "./RegExp.js";

/** This exception is thrown when determinizing an automaton would result in one has too many states. */
export class TooComplexToDeterminizeException extends RuntimeException {
  private readonly automaton: Automaton;
  private readonly regExp: RegExp | null;
  private readonly maxDeterminizedStates: number;

  constructor(regExp: RegExp, cause: TooComplexToDeterminizeException);
  constructor(automaton: Automaton, maxDeterminizedStates: number);
  constructor(a: RegExp | Automaton, b: TooComplexToDeterminizeException | number) {
    if (typeof b === "number") {
      super("Determinizing automaton would result in more than " + b + " states.");
      this.automaton = a as Automaton;
      this.regExp = null;
      this.maxDeterminizedStates = b;
    } else {
      super("Determinizing " + (a as RegExp).getOriginalString() + " would result in more than " + b.maxDeterminizedStates + " states.");
      this.regExp = a as RegExp;
      this.automaton = b.automaton;
      this.maxDeterminizedStates = b.maxDeterminizedStates;
    }
    this.name = "TooComplexToDeterminizeException";
  }

  /** Use this to get the automaton that caused the exception, provided caller used {@link Automaton} constructor. */
  getAutomaton(): Automaton {
    return this.automaton;
  }

  /** Use this to get the regexp that caused the exception, provided caller used {@link RegExp} constructor. */
  getRegExp(): RegExp | null {
    return this.regExp;
  }

  /** Get the maximum allowed determinized states. */
  getMaxDeterminizedStates(): number {
    return this.maxDeterminizedStates;
  }
}
