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

// Port of org.apache.lucene.search.BooleanWeight (Lucene 5.2.1). Java floats are rounded with Math.fround.

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Term } from "../index/Term.js";
import type { Bits } from "../util/Bits.js";
import { BooleanClause, Occur, occurToString } from "./BooleanClause.js";
import { BooleanScorer } from "./BooleanScorer.js";
import type { BooleanQuery } from "./BooleanQuery.js";
import { BoostedScorer, CoordinatingConjunctionScorer, ReqMultiOptScorer, ReqSingleOptScorer } from "./BooleanTopLevelScorers.js";
import type { BulkScorer } from "./BulkScorer.js";
import { ConjunctionScorer } from "./ConjunctionScorer.js";
import { DisjunctionSumScorer } from "./DisjunctionSumScorer.js";
import { Explanation } from "./Explanation.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { MinShouldMatchSumScorer } from "./MinShouldMatchSumScorer.js";
import { ReqExclScorer } from "./ReqExclScorer.js";
import { ReqOptSumScorer } from "./ReqOptSumScorer.js";
import type { Scorer } from "./Scorer.js";
import type { Similarity } from "./similarities/Similarity.js";
import { Weight } from "./Weight.js";

/** Expert: the Weight for BooleanQuery, used to normalize, score and explain these queries. */
export class BooleanWeight extends Weight {
  /** The Similarity implementation. */
  protected similarity: Similarity;
  protected readonly query: BooleanQuery;
  protected weights: Weight[];
  protected maxCoord = 0; // num optional + num required
  private readonly disableCoord: boolean;
  private readonly needsScores: boolean;
  private readonly coords: Float32Array;

  constructor(query: BooleanQuery, searcher: IndexSearcher, needsScores: boolean, disableCoord: boolean) {
    super(query);
    this.query = query;
    this.needsScores = needsScores;
    this.similarity = searcher.getSimilarity(needsScores);
    this.weights = [];
    const clauses = query.clauses();
    for (let i = 0; i < clauses.length; i++) {
      const c = clauses[i]!;
      const w = searcher.createWeight(c.getQuery(), needsScores && c.isScoring());
      this.weights.push(w);
      if (c.isScoring()) {
        this.maxCoord++;
      }
    }

    // precompute coords (0..maxCoord).
    // coords[0] is unused. coords[1] is the same as coord(1, maxCoord) ...
    this.coords = new Float32Array(this.maxCoord + 1).fill(1);
    this.coords[0] = 0;
    if (this.maxCoord > 0 && needsScores && disableCoord === false) {
      // compute coords from the similarity, look for any actual ones.
      let seenActualCoord = false;
      for (let i = 1; i < this.coords.length; i++) {
        this.coords[i] = this.coord(i, this.maxCoord);
        seenActualCoord = seenActualCoord || this.coords[i] !== 1;
      }
      this.disableCoord = seenActualCoord === false;
    } else {
      this.disableCoord = true;
    }
  }

  extractTerms(terms: Set<Term>): void {
    let i = 0;
    for (const clause of this.query.clauses()) {
      // possibly allow clauses that are not scoring when needsScores is false
      if (clause.isScoring() || (this.needsScores === false && clause.isProhibited() === false)) {
        this.weights[i]!.extractTerms(terms);
      }
      i++;
    }
  }

  getValueForNormalization(): number {
    let sum = 0.0; // sum of squared weights
    const clauses = this.query.clauses();
    for (let i = 0; i < this.weights.length; i++) {
      // call sumOfSquaredWeights for all clauses in case of side effects
      const s = this.weights[i]!.getValueForNormalization(); // sum sub weights
      if (clauses[i]!.isScoring()) {
        // only add to sum for scoring clauses
        sum = Math.fround(sum + s);
      }
    }

    const boost = this.query.getBoost();
    sum = Math.fround(sum * Math.fround(boost * boost)); // boost each sub-weight

    return sum;
  }

  coord(overlap: number, maxOverlap: number): number {
    if (overlap === 0) {
      // special case that there are only non-scoring clauses
      return 0;
    } else if (maxOverlap === 1) {
      // LUCENE-4300: in many cases of maxOverlap=1, BQ rewrites itself away, so coord() is not applied. But when BQ
      // cannot optimize itself away for a single clause (minShouldMatch, prohibited clauses, etc), it's wrong to
      // pass maxOverlap=1 to similarity.coord
      return 1;
    } else {
      return this.similarity.coord(overlap, maxOverlap);
    }
  }

  normalize(norm: number, topLevelBoost: number): void {
    topLevelBoost = Math.fround(topLevelBoost * this.query.getBoost()); // incorporate boost
    for (const w of this.weights) {
      // normalize all clauses, (even if non-scoring in case of side affects)
      w.normalize(norm, topLevelBoost);
    }
  }

  explain(context: LeafReaderContext, doc: number): Explanation {
    const minShouldMatch = this.query.getMinimumNumberShouldMatch();
    const subs: Explanation[] = [];
    let coord = 0;
    let sum = 0.0;
    let fail = false;
    let matchCount = 0;
    let shouldMatchCount = 0;
    const clauses = this.query.clauses();
    for (let i = 0; i < this.weights.length; i++) {
      const w = this.weights[i]!;
      const c: BooleanClause = clauses[i]!;
      const e = w.explain(context, doc);
      if (e.isMatch()) {
        if (c.isScoring()) {
          subs.push(e);
          sum = Math.fround(sum + e.getValue());
          coord++;
        } else if (c.isRequired()) {
          subs.push(
            Explanation.match(0, "match on required clause, product of:", Explanation.match(0, occurToString(Occur.FILTER) + " clause"), e),
          );
        } else if (c.isProhibited()) {
          subs.push(Explanation.noMatch("match on prohibited clause (" + c.getQuery().toString() + ")", e));
          fail = true;
        }
        if (!c.isProhibited()) {
          matchCount++;
        }
        if (c.getOccur() === Occur.SHOULD) {
          shouldMatchCount++;
        }
      } else if (c.isRequired()) {
        subs.push(Explanation.noMatch("no match on required clause (" + c.getQuery().toString() + ")", e));
        fail = true;
      }
    }
    if (fail) {
      return Explanation.noMatch("Failure to meet condition(s) of required/prohibited clause(s)", subs);
    } else if (matchCount === 0) {
      return Explanation.noMatch("No matching clauses", subs);
    } else if (shouldMatchCount < minShouldMatch) {
      return Explanation.noMatch("Failure to match minimum number of optional clauses: " + minShouldMatch, subs);
    } else {
      // Replace the "sum of:" with a "product of:" if a coord factor applies
      let result = Explanation.match(sum, "sum of:", subs);
      const coordFactor = this.disableCoord ? 1.0 : this.coord(coord, this.maxCoord);
      if (coordFactor !== 1) {
        result = Explanation.match(
          Math.fround(sum * coordFactor),
          "product of:",
          result,
          Explanation.match(coordFactor, "coord(" + coord + "/" + this.maxCoord + ")"),
        );
      }
      return result;
    }
  }

  /** @internal package-private in Java */
  booleanScorer(context: LeafReaderContext, acceptDocs: Bits | null): BooleanScorer | null {
    const optional: BulkScorer[] = [];
    const clauses = this.query.clauses();
    for (let i = 0; i < this.weights.length; i++) {
      const w = this.weights[i]!;
      const c = clauses[i]!;
      const subScorer = w.bulkScorer(context, acceptDocs);
      if (subScorer === null) {
        if (c.isRequired()) {
          return null;
        }
      } else if (c.isRequired()) {
        // TODO: there are some cases where BooleanScorer would handle conjunctions faster than BooleanScorer2...
        return null;
      } else if (c.isProhibited()) {
        // TODO: there are some cases where BooleanScorer could do this faster
        return null;
      } else {
        optional.push(subScorer);
      }
    }

    if (optional.length === 0) {
      return null;
    }

    if (this.query.getMinimumNumberShouldMatch() > optional.length) {
      return null;
    }

    return new BooleanScorer(this, this.disableCoord, this.maxCoord, optional, Math.max(1, this.query.getMinimumNumberShouldMatch()), this.needsScores);
  }

  override bulkScorer(context: LeafReaderContext, acceptDocs: Bits | null): BulkScorer | null {
    const bulkScorer = this.booleanScorer(context, acceptDocs);
    if (bulkScorer !== null) {
      // BooleanScorer is applicable
      // TODO: what is the right heuristic here?
      let costThreshold: number;
      if (this.query.getMinimumNumberShouldMatch() <= 1) {
        // when all clauses are optional, use BooleanScorer aggressively
        // TODO: is there actually a threshold under which we should rather use the regular scorer?
        costThreshold = -1;
      } else {
        // when a minimum number of clauses should match, BooleanScorer is not very efficient
        // TODO: is there actually a threshold under which we should rather use the regular scorer?
        costThreshold = Math.trunc(context.reader().maxDoc() / 3);
      }

      if (bulkScorer.cost() > costThreshold) {
        return bulkScorer;
      }
    }
    return super.bulkScorer(context, acceptDocs);
  }

  scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
    // initially the user provided value, but if minShouldMatch is >= number of optional clauses, this will be modified
    // to 0 (as we are not really optional)
    let minShouldMatch = this.query.getMinimumNumberShouldMatch();

    const required: Scorer[] = [];
    // clauses that are required AND participate in scoring, subset of 'required'
    const requiredScoring: Scorer[] = [];
    const prohibited: Scorer[] = [];
    const optional: Scorer[] = [];
    const clauses = this.query.clauses();
    for (let i = 0; i < this.weights.length; i++) {
      const w = this.weights[i]!;
      const c = clauses[i]!;
      const subScorer = w.scorer(context, acceptDocs);
      if (subScorer === null) {
        if (c.isRequired()) {
          return null;
        }
      } else if (c.isRequired()) {
        required.push(subScorer);
        if (c.isScoring()) {
          requiredScoring.push(subScorer);
        }
      } else if (c.isProhibited()) {
        prohibited.push(subScorer);
      } else {
        optional.push(subScorer);
      }
    }

    // scorer simplifications:

    if (optional.length === minShouldMatch) {
      // any optional clauses are in fact required
      required.push(...optional);
      requiredScoring.push(...optional);
      optional.length = 0;
      minShouldMatch = 0;
    }

    if (required.length === 0 && optional.length === 0) {
      // no required and optional clauses.
      return null;
    } else if (optional.length < minShouldMatch) {
      // either >1 req scorer, or there are 0 req scorers and at least 1 optional scorer. Therefore if there are not
      // enough optional scorers no documents will be matched by the query
      return null;
    }

    // we don't need scores, so if we have required clauses, drop optional clauses completely
    if (!this.needsScores && minShouldMatch === 0 && required.length > 0) {
      optional.length = 0;
    }

    // three cases: conjunction, disjunction, or mix

    // pure conjunction
    if (optional.length === 0) {
      return this.excl(this.req(required, requiredScoring, this.disableCoord), prohibited);
    }

    // pure disjunction
    if (required.length === 0) {
      return this.excl(this.opt(optional, minShouldMatch, this.disableCoord), prohibited);
    }

    // conjunction-disjunction mix:
    // we create the required and optional pieces with coord disabled, and then combine the two: if minNrShouldMatch >
    // 0, then it's a conjunction: because the optional side must match. otherwise it's required + optional
    const req = this.excl(this.req(required, requiredScoring, true), prohibited);
    const opt = this.opt(optional, minShouldMatch, true);

    // TODO: clean this up: it's horrible
    if (this.disableCoord) {
      if (minShouldMatch > 0) {
        return new ConjunctionScorer(this, [req, opt], [req, opt], 1.0);
      } else {
        return new ReqOptSumScorer(req, opt);
      }
    } else if (optional.length === 1) {
      if (minShouldMatch > 0) {
        return new ConjunctionScorer(this, [req, opt], [req, opt], this.coord(requiredScoring.length + 1, this.maxCoord));
      } else {
        const coordReq = this.coord(requiredScoring.length, this.maxCoord);
        const coordBoth = this.coord(requiredScoring.length + 1, this.maxCoord);
        return new ReqSingleOptScorer(req, opt, coordReq, coordBoth);
      }
    } else {
      if (minShouldMatch > 0) {
        return new CoordinatingConjunctionScorer(this, this.coords, req, requiredScoring.length, opt);
      } else {
        return new ReqMultiOptScorer(req, opt, requiredScoring.length, this.coords);
      }
    }
  }

  /** Create a new scorer for the given required clauses. Note that requiredScoring is a subset of required and contains required clauses that should participate in scoring. */
  private req(required: Scorer[], requiredScoring: Scorer[], disableCoord: boolean): Scorer {
    if (required.length === 1) {
      const req = required[0]!;
      if (this.needsScores === false || (requiredScoring.length === 1 && (disableCoord || this.maxCoord === 1))) {
        return req;
      } else {
        return new BoostedScorer(req, this.coord(requiredScoring.length, this.maxCoord));
      }
    } else {
      return new ConjunctionScorer(this, required, requiredScoring, disableCoord ? 1.0 : this.coord(requiredScoring.length, this.maxCoord));
    }
  }

  private excl(main: Scorer, prohibited: Scorer[]): Scorer {
    if (prohibited.length === 0) {
      return main;
    } else if (prohibited.length === 1) {
      return new ReqExclScorer(main, prohibited[0]!);
    } else {
      const coords = new Float32Array(prohibited.length + 1).fill(1);
      return new ReqExclScorer(main, new DisjunctionSumScorer(this, prohibited, coords, false));
    }
  }

  private opt(optional: Scorer[], minShouldMatch: number, disableCoord: boolean): Scorer {
    if (optional.length === 1) {
      const opt = optional[0]!;
      if (!disableCoord && this.maxCoord > 1) {
        return new BoostedScorer(opt, this.coord(1, this.maxCoord));
      } else {
        return opt;
      }
    } else {
      let coords: ArrayLike<number>;
      if (disableCoord) {
        // sneaky: when we do a minShouldMatch, BQ2 forces disableCoord to true, but we need coords for the scorer
        coords = new Float32Array(optional.length + 1).fill(1);
      } else {
        coords = this.coords;
      }
      if (minShouldMatch > 1) {
        return new MinShouldMatchSumScorer(this, optional, minShouldMatch, coords);
      } else {
        return new DisjunctionSumScorer(this, optional, coords, this.needsScores);
      }
    }
  }
}
