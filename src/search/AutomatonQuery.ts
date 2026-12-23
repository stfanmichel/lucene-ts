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
// Port of org.apache.lucene.search.AutomatonQuery (Lucene 5.2.1).

import type { Term } from "../index/Term.js";
import type { Terms } from "../index/Terms.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import type { AttributeSource } from "../util/AttributeSource.js";
import type { Automaton } from "../util/automaton/Automaton.js";
import { CompiledAutomaton } from "../util/automaton/CompiledAutomaton.js";
import { Operations } from "../util/automaton/Operations.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { MultiTermQuery } from "./MultiTermQuery.js";

/** A {@link Query} that will match terms against a finite-state machine. */
export class AutomatonQuery extends MultiTermQuery {
  /** the automaton to match index terms against */
  protected readonly automaton: Automaton;
  protected readonly compiled: CompiledAutomaton;
  /** term containing the field, and possibly some pattern structure */
  protected readonly term: Term;

  /** Create a new AutomatonQuery from an {@link Automaton}. */
  constructor(term: Term, automaton: Automaton, maxDeterminizedStates: number = Operations.DEFAULT_MAX_DETERMINIZED_STATES, isBinary = false) {
    super(term.field());
    this.term = term;
    this.automaton = automaton;
    this.compiled = new CompiledAutomaton(automaton, null, true, maxDeterminizedStates, isBinary);
  }

  override getTermsEnum(terms: Terms, _atts: AttributeSource): TermsEnum {
    return this.compiled.getTermsEnum(terms);
  }

  override hashCode(): number {
    const prime = 31;
    let result = super.hashCode();
    result = (Math.imul(prime, result) + this.compiled.hashCode()) | 0;
    result = (Math.imul(prime, result) + (this.term === null ? 0 : this.term.hashCode())) | 0;
    return result;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (!super.equals(obj)) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    const other = obj as AutomatonQuery;
    if (!this.compiled.equals(other.compiled)) return false;
    if (this.term === null) {
      if (other.term !== null) return false;
    } else if (!this.term.equals(other.term)) return false;
    return true;
  }

  toStringField(field: string): string {
    let buffer = "";
    if (this.term.field() !== field) {
      buffer += this.term.field();
      buffer += ":";
    }
    buffer += this.constructor.name;
    buffer += " {";
    buffer += "\n";
    buffer += this.automaton.toString();
    buffer += "}";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  /** Returns the automaton used to create this query */
  getAutomaton(): Automaton {
    return this.automaton;
  }
}
