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
// Port of org.apache.lucene.search.WildcardQuery (Lucene 5.2.1).

import type { Term } from "../index/Term.js";
import { Automata } from "../util/automaton/Automata.js";
import type { Automaton } from "../util/automaton/Automaton.js";
import { Operations } from "../util/automaton/Operations.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { AutomatonQuery } from "./AutomatonQuery.js";

const WILDCARD_STRING = 0x2a; // '*'
const WILDCARD_CHAR = 0x3f; // '?'
const WILDCARD_ESCAPE = 0x5c; // '\\'

/** Implements the wildcard search query. Supported wildcards are <code>*</code>, which matches any character sequence (including the empty one), and <code>?</code>, which matches any single character. '\' is the escape character. */
export class WildcardQuery extends AutomatonQuery {
  /** String equality with support for wildcards */
  static readonly WILDCARD_STRING = "*";
  /** Char equality with support for wildcards */
  static readonly WILDCARD_CHAR = "?";
  /** Escape character */
  static readonly WILDCARD_ESCAPE = "\\";

  /** Constructs a query for terms matching <code>term</code>. */
  constructor(term: Term, maxDeterminizedStates: number = Operations.DEFAULT_MAX_DETERMINIZED_STATES) {
    super(term, WildcardQuery.toAutomaton(term), maxDeterminizedStates);
  }

  /** Convert Lucene wildcard syntax into an automaton. */
  static toAutomaton(wildcardquery: Term): Automaton {
    const automata: Automaton[] = [];
    const wildcardText = wildcardquery.text();

    for (let i = 0; i < wildcardText.length; ) {
      const c = wildcardText.codePointAt(i)!;
      let length = c >= 0x10000 ? 2 : 1;
      let handled = false;
      switch (c) {
        case WILDCARD_STRING:
          automata.push(Automata.makeAnyString());
          handled = true;
          break;
        case WILDCARD_CHAR:
          automata.push(Automata.makeAnyChar());
          handled = true;
          break;
        case WILDCARD_ESCAPE:
          // add the next codepoint instead, if it exists
          if (i + length < wildcardText.length) {
            const nextChar = wildcardText.codePointAt(i + length)!;
            length += nextChar >= 0x10000 ? 2 : 1;
            automata.push(Automata.makeChar(nextChar));
            handled = true;
          } // else fallthru, lenient parsing with a trailing \
          break;
        default:
      }
      if (!handled) automata.push(Automata.makeChar(c));
      i += length;
    }

    return Operations.concatenate(automata);
  }

  /** Returns the pattern term. */
  getTerm(): Term {
    return this.term;
  }

  override toStringField(field: string): string {
    let buffer = "";
    if (this.getField() !== field) {
      buffer += this.getField();
      buffer += ":";
    }
    buffer += this.term.text();
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }
}
