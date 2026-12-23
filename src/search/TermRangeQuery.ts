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
// Port of org.apache.lucene.search.TermRangeQuery (Lucene 5.2.1).

import { Term } from "../index/Term.js";
import { Automata } from "../util/automaton/Automata.js";
import type { Automaton } from "../util/automaton/Automaton.js";
import { BytesRef } from "../util/BytesRef.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { AutomatonQuery } from "./AutomatonQuery.js";

/** A Query that matches documents within an range of terms. */
export class TermRangeQuery extends AutomatonQuery {
  private readonly lowerTerm: BytesRef | null;
  private readonly upperTerm: BytesRef | null;
  private readonly includeLower: boolean;
  private readonly includeUpper: boolean;

  /** Constructs a query selecting all terms greater/equal than <code>lowerTerm</code> but less/equal than <code>upperTerm</code>. */
  constructor(field: string, lowerTerm: BytesRef | null, upperTerm: BytesRef | null, includeLower: boolean, includeUpper: boolean) {
    super(new Term(field, lowerTerm as BytesRef), TermRangeQuery.toAutomaton(lowerTerm, upperTerm, includeLower, includeUpper), 2147483647, true);
    this.lowerTerm = lowerTerm;
    this.upperTerm = upperTerm;
    this.includeLower = includeLower;
    this.includeUpper = includeUpper;
  }

  static toAutomaton(lowerTerm: BytesRef | null, upperTerm: BytesRef | null, includeLower: boolean, includeUpper: boolean): Automaton {
    if (lowerTerm === null) {
      // makeBinaryInterval is more picky than we are:
      includeLower = true;
    }
    if (upperTerm === null) {
      // makeBinaryInterval is more picky than we are:
      includeUpper = true;
    }
    return Automata.makeBinaryInterval(lowerTerm, includeLower, upperTerm, includeUpper);
  }

  /** Factory that creates a new TermRangeQuery using Strings for term text. */
  static newStringRange(field: string, lowerTerm: string | null, upperTerm: string | null, includeLower: boolean, includeUpper: boolean): TermRangeQuery {
    const lower = lowerTerm === null ? null : new BytesRef(lowerTerm);
    const upper = upperTerm === null ? null : new BytesRef(upperTerm);
    return new TermRangeQuery(field, lower, upper, includeLower, includeUpper);
  }

  /** Returns the lower value of this range query */
  getLowerTerm(): BytesRef | null {
    return this.lowerTerm;
  }

  /** Returns the upper value of this range query */
  getUpperTerm(): BytesRef | null {
    return this.upperTerm;
  }

  /** Returns <code>true</code> if the lower endpoint is inclusive */
  includesLower(): boolean {
    return this.includeLower;
  }

  /** Returns <code>true</code> if the upper endpoint is inclusive */
  includesUpper(): boolean {
    return this.includeUpper;
  }

  override toStringField(field: string): string {
    let buffer = "";
    if (this.getField() !== field) {
      buffer += this.getField();
      buffer += ":";
    }
    buffer += this.includeLower ? "[" : "{";
    // TODO: all these toStrings for queries should just output the bytes, it might not be UTF-8!
    // and for the details in the query we should show the reasons
    buffer += this.lowerTerm !== null ? (Term.toString(this.lowerTerm) === "*" ? "\\*" : Term.toString(this.lowerTerm)) : "*";
    buffer += " TO ";
    buffer += this.upperTerm !== null ? (Term.toString(this.upperTerm) === "*" ? "\\*" : Term.toString(this.upperTerm)) : "*";
    buffer += this.includeUpper ? "]" : "}";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  override hashCode(): number {
    const prime = 31;
    let result = super.hashCode();
    result = (Math.imul(prime, result) + (this.includeLower ? 1231 : 1237)) | 0;
    result = (Math.imul(prime, result) + (this.includeUpper ? 1231 : 1237)) | 0;
    result = (Math.imul(prime, result) + (this.lowerTerm === null ? 0 : this.lowerTerm.hashCode())) | 0;
    result = (Math.imul(prime, result) + (this.upperTerm === null ? 0 : this.upperTerm.hashCode())) | 0;
    return result;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (!super.equals(obj)) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    const other = obj as TermRangeQuery;
    if (this.includeLower !== other.includeLower) return false;
    if (this.includeUpper !== other.includeUpper) return false;
    if (this.lowerTerm === null) {
      if (other.lowerTerm !== null) return false;
    } else if (!this.lowerTerm.equals(other.lowerTerm)) return false;
    if (this.upperTerm === null) {
      if (other.upperTerm !== null) return false;
    } else if (!this.upperTerm.equals(other.upperTerm)) return false;
    return true;
  }
}
