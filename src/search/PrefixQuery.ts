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
// Port of org.apache.lucene.search.PrefixQuery (Lucene 5.2.1).

import { NullPointerException } from "../errors.js";
import type { Term } from "../index/Term.js";
import { lassert } from "../util/assertions.js";
import { Automaton } from "../util/automaton/Automaton.js";
import type { BytesRef } from "../util/BytesRef.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { AutomatonQuery } from "./AutomatonQuery.js";

/** A Query that matches documents containing terms with a specified prefix. */
export class PrefixQuery extends AutomatonQuery {
  /** Constructs a query for terms starting with <code>prefix</code>. */
  constructor(prefix: Term) {
    // It's OK to pass unlimited maxDeterminizedStates: the automaton is born small and determinized:
    super(prefix, PrefixQuery.toAutomaton(prefix.bytes()), 2147483647, true);
    if (prefix === null || prefix === undefined) throw new NullPointerException("prefix cannot be null");
  }

  /** Build an automaton accepting all terms with the specified prefix. */
  static toAutomaton(prefix: BytesRef): Automaton {
    const automaton = new Automaton();
    let lastState = automaton.createState();
    for (let i = 0; i < prefix.length; i++) {
      const state = automaton.createState();
      automaton.addTransition(lastState, state, prefix.bytes[prefix.offset + i]! & 0xff);
      lastState = state;
    }
    automaton.setAccept(lastState, true);
    automaton.addTransition(lastState, lastState, 0, 255);
    automaton.finishState();
    lassert(() => automaton.isDeterministic());
    return automaton;
  }

  /** Returns the prefix of this query. */
  getPrefix(): Term {
    return this.term;
  }

  override toStringField(field: string): string {
    let buffer = "";
    if (this.getField() !== field) {
      buffer += this.getField();
      buffer += ":";
    }
    buffer += this.term.text();
    buffer += "*";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  override hashCode(): number {
    const prime = 31;
    let result = super.hashCode();
    result = (Math.imul(prime, result) + this.term.hashCode()) | 0;
    return result;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (!super.equals(obj)) return false;
    const other = obj as PrefixQuery;
    return this.term.equals(other.term);
  }
}
