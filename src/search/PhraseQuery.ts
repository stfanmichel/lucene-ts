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

// Port of org.apache.lucene.search.PhraseQuery (Lucene 5.2.1). Java floats are rounded with Math.fround.
// Deviation: the Java nested classes PostingsAndFreq / PhraseWeight are a top-level exported class / a module-private class.

import { IllegalArgumentException, IllegalStateException, NullPointerException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { PostingsEnum } from "../index/PostingsEnum.js";
import { Term } from "../index/Term.js";
import { TermContext } from "../index/TermContext.js";
import { ArrayUtil } from "../util/ArrayUtil.js";
import type { Bits } from "../util/Bits.js";
import { floatToString } from "../util/JavaNumbers.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { BooleanQuery } from "./BooleanQuery.js";
import { ExactPhraseScorer } from "./ExactPhraseScorer.js";
import { Explanation } from "./Explanation.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import type { Scorer } from "./Scorer.js";
import type { SimWeight, Similarity } from "./similarities/Similarity.js";
import { SloppyPhraseScorer } from "./SloppyPhraseScorer.js";
import { TermQuery } from "./TermQuery.js";
import type { TermStatistics } from "./TermStatistics.js";
import { Weight } from "./Weight.js";

/** Postings of one phrase term with its position in the phrase (used by the phrase scorers). */
export class PostingsAndFreq {
  readonly postings: PostingsEnum;
  readonly position: number;
  readonly terms: readonly Term[] | null;
  readonly nTerms: number; // for faster comparisons

  constructor(postings: PostingsEnum, position: number, ...terms: Term[]) {
    this.postings = postings;
    this.position = position;
    this.nTerms = terms === null ? 0 : terms.length;
    if (this.nTerms > 0) {
      if (terms.length === 1) {
        this.terms = terms;
      } else {
        const terms2 = [...terms];
        terms2.sort((a, b) => a.compareTo(b));
        this.terms = terms2;
      }
    } else {
      this.terms = null;
    }
  }

  compareTo(other: PostingsAndFreq): number {
    if (this.position !== other.position) {
      return this.position - other.position;
    }
    if (this.nTerms !== other.nTerms) {
      return this.nTerms - other.nTerms;
    }
    if (this.nTerms === 0) {
      return 0;
    }
    for (let i = 0; i < this.terms!.length; i++) {
      const res = this.terms![i]!.compareTo(other.terms![i]!);
      if (res !== 0) return res;
    }
    return 0;
  }
}

/** Java ArrayList.hashCode() */
function listHashCode<T>(list: readonly T[], h: (e: T) => number): number {
  let result = 1;
  for (const e of list) result = (Math.imul(31, result) + h(e)) | 0;
  return result;
}

/**
 * A Query that matches documents containing a particular sequence of terms. A PhraseQuery is built by QueryParser for
 * input like <code>"new york"</code>.
 */
export class PhraseQuery extends Query {
  private field: string | null = null;
  private terms: Term[] = [];
  private positions: number[] = [];

  private slop = 0;

  /** Constructs an empty phrase query. */
  constructor() {
    super();
  }

  /** Sets the number of other words permitted between words in query phrase. If zero, then this is an exact phrase search. */
  setSlop(s: number): void {
    if (s < 0) {
      throw new IllegalArgumentException("slop value cannot be negative");
    }
    this.slop = s | 0;
  }

  /** Returns the slop. */
  getSlop(): number {
    return this.slop;
  }

  /** Adds a term to the end of the query phrase. The relative position of the term is the one immediately after the last term added. */
  add(term: Term): void;
  /** Adds a term to the end of the query phrase. The relative position of the term within the phrase is specified explicitly. */
  add(term: Term, position: number): void;
  add(term: Term, position?: number): void {
    if (position === undefined) {
      position = 0;
      if (this.positions.length > 0) {
        position = this.positions[this.positions.length - 1]! + 1;
      }
    }
    if (term === null || term === undefined) throw new NullPointerException("Term must not be null");
    if (this.positions.length > 0) {
      const previousPosition = this.positions[this.positions.length - 1]!;
      if (position < previousPosition) {
        throw new IllegalArgumentException("Positions must be added in order. Got position=" + position + " while previous position was " + previousPosition);
      }
    } else if (position < 0) {
      throw new IllegalArgumentException("Positions must be positive, got " + position);
    }
    if (this.terms.length === 0) {
      this.field = term.field();
    } else if (term.field() !== this.field) {
      throw new IllegalArgumentException("All phrase terms must be in the same field: " + term);
    }

    this.terms.push(term);
    this.positions.push(position);
  }

  /** Returns the set of terms in this phrase. */
  getTerms(): Term[] {
    return [...this.terms];
  }

  /** Returns the relative positions of terms in this phrase. */
  getPositions(): number[] {
    return [...this.positions];
  }

  override rewrite(reader: IndexReader): Query {
    if (this.terms.length === 0) {
      const bq = new BooleanQuery();
      bq.setBoost(this.getBoost());
      return bq;
    } else if (this.terms.length === 1) {
      const tq = new TermQuery(this.terms[0]!);
      tq.setBoost(this.getBoost());
      return tq;
    } else if (this.positions[0] !== 0) {
      const terms = this.getTerms();
      const positions = this.getPositions();
      const rewritten = new PhraseQuery();
      for (let i = 0; i < terms.length; ++i) {
        rewritten.add(terms[i]!, positions[i]! - positions[0]!);
      }
      rewritten.setBoost(this.getBoost());
      rewritten.setSlop(this.getSlop());
      return rewritten;
    } else {
      return super.rewrite(reader);
    }
  }

  override createWeight(searcher: IndexSearcher, needsScores: boolean): Weight {
    return new PhraseWeight(this, searcher, needsScores);
  }

  /** Prints a user-readable version of this query. */
  toStringField(f: string): string {
    let buffer = "";
    if (this.field !== null && this.field !== f) {
      buffer += this.field;
      buffer += ":";
    }

    buffer += '"';
    const maxPosition = this.positions.length === 0 ? -1 : this.positions[this.positions.length - 1]!;

    const pieces: Array<string | null> = new Array<string | null>(maxPosition + 1).fill(null);
    for (let i = 0; i < this.terms.length; i++) {
      const pos = this.positions[i]!;
      let s = pieces[pos]!;
      if (s === null) {
        s = this.terms[i]!.text();
      } else {
        s = s + "|" + this.terms[i]!.text();
      }
      pieces[pos] = s;
    }
    for (let i = 0; i < pieces.length; i++) {
      if (i > 0) {
        buffer += " ";
      }
      const s = pieces[i];
      if (s === null) {
        buffer += "?";
      } else {
        buffer += s;
      }
    }
    buffer += '"';

    if (this.slop !== 0) {
      buffer += "~";
      buffer += this.slop;
    }

    buffer += ToStringUtils.boost(this.getBoost());

    return buffer;
  }

  /** Returns true iff <code>o</code> is equal to this. */
  override equals(o: unknown): boolean {
    if (!(o instanceof PhraseQuery)) return false;
    return (
      super.equals(o) &&
      this.slop === o.slop &&
      this.terms.length === o.terms.length &&
      this.terms.every((t, i) => t.equals(o.terms[i]!)) &&
      this.positions.length === o.positions.length &&
      this.positions.every((p, i) => p === o.positions[i])
    );
  }

  /** Returns a hash code value for this object. */
  override hashCode(): number {
    return super.hashCode() ^ this.slop ^ listHashCode(this.terms, (t) => t.hashCode()) ^ listHashCode(this.positions, (p) => p);
  }

  /** @internal accessors for PhraseWeight (private fields in Java's enclosing class) */
  _field(): string {
    return this.field!;
  }
}

class PhraseWeight extends Weight {
  private readonly query: PhraseQuery;
  private readonly similarity: Similarity;
  private readonly stats: SimWeight;
  private readonly needsScores: boolean;
  private readonly states: TermContext[];
  private readonly terms: Term[];
  private readonly positions: number[];
  private readonly field: string;
  private readonly slop: number;

  constructor(query: PhraseQuery, searcher: IndexSearcher, needsScores: boolean) {
    super(query);
    this.query = query;
    const positions = query.getPositions();
    if (positions.length < 2) {
      throw new IllegalStateException("PhraseWeight does not support less than 2 terms, call rewrite first");
    } else if (positions[0] !== 0) {
      throw new IllegalStateException("PhraseWeight requires that the first position is 0, call rewrite first");
    }
    this.positions = positions;
    this.terms = query.getTerms();
    this.field = query._field();
    this.slop = query.getSlop();
    this.needsScores = needsScores;
    this.similarity = searcher.getSimilarity(needsScores);
    const context = searcher.getTopReaderContext();

    this.states = new Array<TermContext>(this.terms.length);
    const termStats: TermStatistics[] = new Array<TermStatistics>(this.terms.length);
    for (let i = 0; i < this.terms.length; i++) {
      const term = this.terms[i]!;
      this.states[i] = TermContext.build(context, term);
      termStats[i] = searcher.termStatistics(term, this.states[i]!);
    }
    this.stats = this.similarity.computeWeight(query.getBoost(), searcher.collectionStatistics(this.field), ...termStats);
  }

  extractTerms(queryTerms: Set<Term>): void {
    for (const t of this.terms) queryTerms.add(t);
  }

  override toString(): string {
    return "weight(" + this.query + ")";
  }

  getValueForNormalization(): number {
    return this.stats.getValueForNormalization();
  }

  normalize(queryNorm: number, topLevelBoost: number): void {
    this.stats.normalize(queryNorm, topLevelBoost);
  }

  scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
    const reader = context.reader();
    const liveDocs = acceptDocs;
    const postingsFreqs: PostingsAndFreq[] = new Array<PostingsAndFreq>(this.terms.length);

    const fieldTerms = reader.terms(this.field);
    if (fieldTerms === null) {
      return null;
    }

    if (fieldTerms.hasPositions() === false) {
      throw new IllegalStateException('field "' + this.field + '" was indexed without position data; cannot run PhraseQuery (phrase=' + this.getQuery() + ")");
    }

    // Reuse single TermsEnum below:
    const te = fieldTerms.iterator();

    for (let i = 0; i < this.terms.length; i++) {
      const t = this.terms[i]!;
      const state = this.states[i]!.get(context.ord);
      if (state === null) {
        /* term doesnt exist in this segment */
        return null;
      }
      te.seekExact(t.bytes(), state);
      const postingsEnum = te.postings(liveDocs, null, PostingsEnum.POSITIONS);

      // PhraseQuery on a field that did not index positions.
      postingsFreqs[i] = new PostingsAndFreq(postingsEnum!, this.positions[i]!, t);
    }

    // sort by increasing docFreq order
    if (this.slop === 0) {
      ArrayUtil.timSort(postingsFreqs);
    }

    if (this.slop === 0) {
      // optimize exact case
      return new ExactPhraseScorer(this, postingsFreqs, this.similarity.simScorer(this.stats, context), this.needsScores);
    } else {
      return new SloppyPhraseScorer(this, postingsFreqs, this.slop, this.similarity.simScorer(this.stats, context), this.needsScores);
    }
  }

  explain(context: LeafReaderContext, doc: number): Explanation {
    const scorer = this.scorer(context, context.reader().getLiveDocs());
    if (scorer !== null) {
      const newDoc = scorer.advance(doc);
      if (newDoc === doc) {
        const freq = this.slop === 0 ? scorer.freq() : (scorer as SloppyPhraseScorer).sloppyFreq();
        const docScorer = this.similarity.simScorer(this.stats, context);
        const freqExplanation = Explanation.match(freq, "phraseFreq=" + floatToString(freq));
        const scoreExplanation = docScorer.explain(doc, freqExplanation);
        return Explanation.match(
          scoreExplanation.getValue(),
          "weight(" + this.getQuery() + " in " + doc + ") [" + this.similarity.constructor.name + "], result of:",
          scoreExplanation,
        );
      }
    }

    return Explanation.noMatch("no matching term");
  }
}

