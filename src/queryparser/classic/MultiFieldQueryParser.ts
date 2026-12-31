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

// Port of org.apache.lucene.queryparser.classic.MultiFieldQueryParser (Lucene 5.2.1).
// Deviations: getFieldQuery(field, text, int slop) and getFieldQuery(field, text, boolean quoted) are one overridden method (dispatch on the type of the
// third argument); the static parse overloads are one method dispatching on the arguments; the boosts map is a Map<string, number> (floats).

import type { Analyzer } from "../../analysis/Analyzer.js";
import { IllegalArgumentException } from "../../errors.js";
import { BooleanClause, Occur } from "../../search/BooleanClause.js";
import { BooleanQuery } from "../../search/BooleanQuery.js";
import { MultiPhraseQuery } from "../../search/MultiPhraseQuery.js";
import { PhraseQuery } from "../../search/PhraseQuery.js";
import type { Query } from "../../search/Query.js";
import { QueryParser } from "./QueryParser.js";

/** A QueryParser which constructs queries to search multiple fields. */
export class MultiFieldQueryParser extends QueryParser {
  protected fields: string[];
  protected boosts: Map<string, number> | null = null;

  /** Creates a MultiFieldQueryParser. Allows passing of a map with term to Boost, and the boost to apply to each term. */
  constructor(fields: string[], analyzer: Analyzer, boosts?: Map<string, number>) {
    super(null as unknown as string, analyzer);
    this.fields = fields;
    if (boosts !== undefined) this.boosts = boosts;
  }

  protected override getFieldQuery(field: string | null, queryText: string, quotedOrSlop: boolean | number): Query | null {
    if (typeof quotedOrSlop === "number") {
      const slop = quotedOrSlop;
      if (field === null) {
        const clauses: BooleanClause[] = [];
        for (let i = 0; i < this.fields.length; i++) {
          const q = super.getFieldQuery(this.fields[i]!, queryText, true);
          if (q !== null) {
            // If the user passes a map of boosts
            if (this.boosts !== null) {
              // Get the boost from the map and apply them
              const boost = this.boosts.get(this.fields[i]!);
              if (boost !== undefined) q.setBoost(boost);
            }
            this.applySlop(q, slop);
            clauses.push(new BooleanClause(q, Occur.SHOULD));
          }
        }
        if (clauses.length === 0) {
          // happens for stopwords
          return null;
        }
        return this.getBooleanQuery(clauses, true);
      }
      const q = super.getFieldQuery(field, queryText, true);
      this.applySlop(q, slop);
      return q;
    }
    const quoted = quotedOrSlop;
    if (field === null) {
      const clauses: BooleanClause[] = [];
      for (let i = 0; i < this.fields.length; i++) {
        const q = super.getFieldQuery(this.fields[i]!, queryText, quoted);
        if (q !== null) {
          // If the user passes a map of boosts
          if (this.boosts !== null) {
            // Get the boost from the map and apply them
            const boost = this.boosts.get(this.fields[i]!);
            if (boost !== undefined) q.setBoost(boost);
          }
          clauses.push(new BooleanClause(q, Occur.SHOULD));
        }
      }
      if (clauses.length === 0) {
        // happens for stopwords
        return null;
      }
      return this.getBooleanQuery(clauses, true);
    }
    return super.getFieldQuery(field, queryText, quoted);
  }

  private applySlop(q: Query | null, slop: number): void {
    if (q instanceof PhraseQuery) q.setSlop(slop);
    else if (q instanceof MultiPhraseQuery) q.setSlop(slop);
  }

  protected override getFuzzyQuery(field: string | null, termStr: string, minSimilarity: number): Query {
    if (field === null) {
      const clauses: BooleanClause[] = [];
      for (let i = 0; i < this.fields.length; i++) {
        clauses.push(new BooleanClause(this.getFuzzyQuery(this.fields[i]!, termStr, minSimilarity), Occur.SHOULD));
      }
      return this.getBooleanQuery(clauses, true)!;
    }
    return super.getFuzzyQuery(field, termStr, minSimilarity);
  }

  protected override getPrefixQuery(field: string | null, termStr: string): Query {
    if (field === null) {
      const clauses: BooleanClause[] = [];
      for (let i = 0; i < this.fields.length; i++) {
        clauses.push(new BooleanClause(this.getPrefixQuery(this.fields[i]!, termStr), Occur.SHOULD));
      }
      return this.getBooleanQuery(clauses, true)!;
    }
    return super.getPrefixQuery(field, termStr);
  }

  protected override getWildcardQuery(field: string | null, termStr: string): Query {
    if (field === null) {
      const clauses: BooleanClause[] = [];
      for (let i = 0; i < this.fields.length; i++) {
        clauses.push(new BooleanClause(this.getWildcardQuery(this.fields[i]!, termStr), Occur.SHOULD));
      }
      return this.getBooleanQuery(clauses, true)!;
    }
    return super.getWildcardQuery(field, termStr);
  }

  protected override getRangeQuery(field: string | null, part1: string | null, part2: string | null, startInclusive: boolean, endInclusive: boolean): Query {
    if (field === null) {
      const clauses: BooleanClause[] = [];
      for (let i = 0; i < this.fields.length; i++) {
        clauses.push(new BooleanClause(this.getRangeQuery(this.fields[i]!, part1, part2, startInclusive, endInclusive), Occur.SHOULD));
      }
      return this.getBooleanQuery(clauses, true)!;
    }
    return super.getRangeQuery(field, part1, part2, startInclusive, endInclusive);
  }

  protected override getRegexpQuery(field: string | null, termStr: string): Query {
    if (field === null) {
      const clauses: BooleanClause[] = [];
      for (let i = 0; i < this.fields.length; i++) {
        clauses.push(new BooleanClause(this.getRegexpQuery(this.fields[i]!, termStr), Occur.SHOULD));
      }
      return this.getBooleanQuery(clauses, true)!;
    }
    return super.getRegexpQuery(field, termStr);
  }

  /**
   * Parses a query which searches on the fields specified.
   * - parse(queries: string[], fields: string[], analyzer): one query per field, combined with SHOULD
   * - parse(query: string, fields: string[], flags: Occur[], analyzer): the same query on every field with the given flags
   * - parse(queries: string[], fields: string[], flags: Occur[], analyzer): one query per field with the given flags
   */
  static parse(queries: string[], fields: string[], analyzer: Analyzer): Query;
  static parse(query: string, fields: string[], flags: Occur[], analyzer: Analyzer): Query;
  static parse(queries: string[], fields: string[], flags: Occur[], analyzer: Analyzer): Query;
  static parse(a: string | string[], fields: string[], b: Occur[] | Analyzer, c?: Analyzer): Query {
    const bQuery = new BooleanQuery();
    if (c === undefined) {
      const queries = a as string[];
      const analyzer = b as Analyzer;
      if (queries.length !== fields.length) throw new IllegalArgumentException("queries.length != fields.length");
      for (let i = 0; i < fields.length; i++) {
        const qp = new QueryParser(fields[i]!, analyzer);
        const q = qp.parse(queries[i]!);
        if (q !== null && (!(q instanceof BooleanQuery) || q.clauses().length > 0)) bQuery.add(q, Occur.SHOULD);
      }
      return bQuery;
    }
    const flags = b as Occur[];
    if (typeof a === "string") {
      if (fields.length !== flags.length) throw new IllegalArgumentException("fields.length != flags.length");
      for (let i = 0; i < fields.length; i++) {
        const qp = new QueryParser(fields[i]!, c);
        const q = qp.parse(a);
        if (q !== null && (!(q instanceof BooleanQuery) || q.clauses().length > 0)) bQuery.add(q, flags[i]!);
      }
      return bQuery;
    }
    if (!(a.length === fields.length && a.length === flags.length)) {
      throw new IllegalArgumentException("queries, fields, and flags array have have different length");
    }
    for (let i = 0; i < fields.length; i++) {
      const qp = new QueryParser(fields[i]!, c);
      const q = qp.parse(a[i]!);
      if (q !== null && (!(q instanceof BooleanQuery) || q.clauses().length > 0)) bQuery.add(q, flags[i]!);
    }
    return bQuery;
  }
}
