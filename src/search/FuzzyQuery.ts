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
// Port of org.apache.lucene.search.FuzzyQuery (Lucene 5.2.1).

import { IllegalArgumentException } from "../errors.js";
import { SingleTermsEnum } from "../index/SingleTermsEnum.js";
import type { Term } from "../index/Term.js";
import type { Terms } from "../index/Terms.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import type { AttributeSource } from "../util/AttributeSource.js";
import { LevenshteinAutomata } from "../util/automaton/LevenshteinAutomata.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { FuzzyTermsEnum } from "./FuzzyTermsEnum.js";
import { MultiTermQuery, TopTermsBlendedFreqScoringRewrite } from "./MultiTermQuery.js";

/** Implements the fuzzy search query. The similarity measurement is based on the Damerau-Levenshtein (optimal string alignment) algorithm. */
export class FuzzyQuery extends MultiTermQuery {
  static readonly defaultMaxEdits = LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE;
  static readonly defaultPrefixLength = 0;
  static readonly defaultMaxExpansions = 50;
  static readonly defaultTranspositions = true;

  private readonly maxEdits: number;
  private readonly maxExpansions: number;
  private readonly transpositions: boolean;
  private readonly prefixLength: number;
  private readonly term: Term;

  /** Create a new FuzzyQuery that will match terms with an edit distance of at most <code>maxEdits</code> to <code>term</code>. */
  constructor(
    term: Term,
    maxEdits: number = FuzzyQuery.defaultMaxEdits,
    prefixLength: number = FuzzyQuery.defaultPrefixLength,
    maxExpansions: number = FuzzyQuery.defaultMaxExpansions,
    transpositions: boolean = FuzzyQuery.defaultTranspositions,
  ) {
    super(term.field());

    if (maxEdits < 0 || maxEdits > LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE) {
      throw new IllegalArgumentException("maxEdits must be between 0 and " + LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE);
    }
    if (prefixLength < 0) {
      throw new IllegalArgumentException("prefixLength cannot be negative.");
    }
    if (maxExpansions <= 0) {
      throw new IllegalArgumentException("maxExpansions must be positive.");
    }

    this.term = term;
    this.maxEdits = maxEdits;
    this.prefixLength = prefixLength;
    this.transpositions = transpositions;
    this.maxExpansions = maxExpansions;
    this.setRewriteMethod(new TopTermsBlendedFreqScoringRewrite(maxExpansions));
  }

  /** @return the maximum number of edit distances allowed for this query to match. */
  getMaxEdits(): number {
    return this.maxEdits;
  }

  /** Returns the non-fuzzy prefix length. */
  getPrefixLength(): number {
    return this.prefixLength;
  }

  /** Returns true if transpositions should be treated as a primitive edit operation. */
  getTranspositions(): boolean {
    return this.transpositions;
  }

  override getTermsEnum(terms: Terms, atts: AttributeSource): TermsEnum {
    if (this.maxEdits === 0 || this.prefixLength >= this.term.text().length) {
      // can only match if it's exact
      return new SingleTermsEnum(terms.iterator(), this.term.bytes());
    }
    return new FuzzyTermsEnum(terms, atts, this.getTerm(), this.maxEdits, this.prefixLength, this.transpositions);
  }

  /** Returns the pattern term. */
  getTerm(): Term {
    return this.term;
  }

  toStringField(field: string): string {
    let buffer = "";
    if (this.term.field() !== field) {
      buffer += this.term.field();
      buffer += ":";
    }
    buffer += this.term.text();
    buffer += "~";
    buffer += String(this.maxEdits);
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  override hashCode(): number {
    const prime = 31;
    let result = super.hashCode();
    result = (Math.imul(prime, result) + this.maxEdits) | 0;
    result = (Math.imul(prime, result) + this.prefixLength) | 0;
    result = (Math.imul(prime, result) + this.maxExpansions) | 0;
    result = (Math.imul(prime, result) + (this.transpositions ? 0 : 1)) | 0;
    result = (Math.imul(prime, result) + (this.term === null ? 0 : this.term.hashCode())) | 0;
    return result;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (!super.equals(obj)) return false;
    if (this.constructor !== (obj as object).constructor) return false;
    const other = obj as FuzzyQuery;
    if (this.maxEdits !== other.maxEdits) return false;
    if (this.prefixLength !== other.prefixLength) return false;
    if (this.maxExpansions !== other.maxExpansions) return false;
    if (this.transpositions !== other.transpositions) return false;
    if (this.term === null) {
      if (other.term !== null) return false;
    } else if (!this.term.equals(other.term)) return false;
    return true;
  }

  /** @deprecated pass integer edit distances instead. */
  static readonly defaultMinSimilarity = LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE;

  /** Helper function to convert from deprecated "minimumSimilarity" fractions to raw edit distances. @deprecated */
  static floatToEdits(minimumSimilarity: number, termLen: number): number {
    if (minimumSimilarity >= 1.0) {
      return Math.trunc(Math.min(minimumSimilarity, LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE));
    } else if (minimumSimilarity === 0.0) {
      return 0; // 0 means exact, not infinite # of edits!
    }
    return Math.min(Math.trunc((1.0 - minimumSimilarity) * termLen), LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE);
  }
}
