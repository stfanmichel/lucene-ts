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
// Port of org.apache.lucene.search.RegexpQuery (Lucene 5.2.1).

import type { Term } from "../index/Term.js";
import type { Automaton } from "../util/automaton/Automaton.js";
import type { AutomatonProvider } from "../util/automaton/AutomatonProvider.js";
import { Operations } from "../util/automaton/Operations.js";
import { RegExp } from "../util/automaton/RegExp.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { AutomatonQuery } from "./AutomatonQuery.js";

const defaultProvider: AutomatonProvider = {
  getAutomaton(_name: string): Automaton | null {
    return null;
  },
};

/** A fast regular expression query based on the {@link org.apache.lucene.util.automaton} package. */
export class RegexpQuery extends AutomatonQuery {
  /** Constructs a query for terms matching <code>term</code>. By default, all regular expression features are enabled. */
  constructor(
    term: Term,
    flags: number = RegExp.ALL,
    provider: AutomatonProvider | number = defaultProvider,
    maxDeterminizedStates: number = Operations.DEFAULT_MAX_DETERMINIZED_STATES,
  ) {
    // (term, flags, maxDeterminizedStates) overload
    const prov = typeof provider === "number" ? defaultProvider : provider;
    const max = typeof provider === "number" ? provider : maxDeterminizedStates;
    super(term, new RegExp(term.text(), flags).toAutomaton(prov, max), max);
  }

  /** Prints a user-readable version of this query. */
  override toStringField(field: string): string {
    let buffer = "";
    if (this.term.field() !== field) {
      buffer += this.term.field();
      buffer += ":";
    }
    buffer += "/";
    buffer += this.term.text();
    buffer += "/";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }
}
