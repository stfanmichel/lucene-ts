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

// Port of org.apache.lucene.search.TermQuery (Lucene 5.2.1).

import { IllegalArgumentException, NullPointerException } from "../errors.js";
import type { IndexReaderContext } from "../index/IndexReaderContext.js";
import type { LeafReader } from "../index/LeafReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { PostingsEnum } from "../index/PostingsEnum.js";
import { ReaderUtil } from "../index/ReaderUtil.js";
import { Term } from "../index/Term.js";
import { TermContext } from "../index/TermContext.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import { lassert } from "../util/assertions.js";
import { floatToString } from "../util/JavaNumbers.js";
import type { Bits } from "../util/Bits.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { CollectionStatistics } from "./CollectionStatistics.js";
import { Explanation } from "./Explanation.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import type { Scorer } from "./Scorer.js";
import type { SimWeight, Similarity } from "./similarities/Similarity.js";
import { addTerm } from "./termSet.js";
import { TermScorer } from "./TermScorer.js";
import { TermStatistics } from "./TermStatistics.js";
import { Weight } from "./Weight.js";

/** A Query that matches documents containing a term. This may be combined with other terms with a {@link BooleanQuery}. */
export class TermQuery extends Query {
  private readonly term: Term;
  private readonly perReaderTermState: TermContext | null;

  /** Constructs a query for the term <code>t</code>. */
  constructor(t: Term);
  /** Expert: constructs a TermQuery that will use the provided docFreq instead of looking up the docFreq against the searcher. */
  constructor(t: Term, states: TermContext);
  constructor(t: Term, states?: TermContext) {
    super();
    if (t === null || t === undefined) throw new NullPointerException();
    this.term = t;
    if (states === undefined) {
      this.perReaderTermState = null;
    } else {
      lassert(() => states !== null);
      if (states.hasOnlyRealTerms() === false) {
        throw new IllegalArgumentException("Term queries must be created on real terms");
      }
      this.perReaderTermState = states;
    }
  }

  /** Returns the term of this query. */
  getTerm(): Term {
    return this.term;
  }

  override createWeight(searcher: IndexSearcher, needsScores: boolean): Weight {
    const context: IndexReaderContext = searcher.getTopReaderContext();
    let termState: TermContext;
    if (this.perReaderTermState === null || this.perReaderTermState.topReaderContext !== context) {
      // make TermQuery single-pass if we don't have a PRTS or if the context differs!
      termState = TermContext.build(context, this.term);
    } else {
      // PRTS was pre-build for this IS
      termState = this.perReaderTermState;
    }

    return new TermWeight(this, searcher, needsScores, termState);
  }

  toStringField(field: string): string {
    let buffer = "";
    if (this.term.field() !== field) {
      buffer += this.term.field();
      buffer += ":";
    }
    buffer += this.term.text();
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }

  /** Returns true iff <code>o</code> is equal to this. */
  override equals(o: unknown): boolean {
    if (!(o instanceof TermQuery)) return false;
    return super.equals(o) && this.term.equals(o.term);
  }

  /** Returns a hash code value for this object. */
  override hashCode(): number {
    return super.hashCode() ^ this.term.hashCode();
  }
}

class TermWeight extends Weight {
  private readonly similarity: Similarity;
  private readonly stats: SimWeight;
  private readonly termStates: TermContext;
  private readonly needsScores: boolean;
  private readonly query: TermQuery;

  constructor(query: TermQuery, searcher: IndexSearcher, needsScores: boolean, termStates: TermContext) {
    super(query);
    this.query = query;
    this.needsScores = needsScores;
    lassert(() => termStates !== null, () => "TermContext must not be null");
    // checked with a real exception in TermQuery constructor
    lassert(() => termStates.hasOnlyRealTerms());
    this.termStates = termStates;
    this.similarity = searcher.getSimilarity(needsScores);

    let collectionStats: CollectionStatistics;
    let termStats: TermStatistics;
    const term = query.getTerm();
    if (needsScores) {
      collectionStats = searcher.collectionStatistics(term.field());
      termStats = searcher.termStatistics(term, termStates);
    } else {
      // we do not need the actual stats, use fake stats with docFreq=maxDoc and ttf=-1
      const maxDoc = searcher.getIndexReader().maxDoc();
      const docFreq = termStates.docFreq();
      const totalTermFreq = termStates.totalTermFreq();
      collectionStats = new CollectionStatistics(term.field(), maxDoc, -1, -1, -1);
      termStats = new TermStatistics(term.bytes(), docFreq, totalTermFreq);
    }

    this.stats = this.similarity.computeWeight(this.getQuery().getBoost(), collectionStats, termStats);
  }

  extractTerms(terms: Set<Term>): void {
    addTerm(terms, this.query.getTerm());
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
    lassert(
      () => this.termStates.topReaderContext === ReaderUtil.getTopLevelContext(context),
      () => "The top-reader used to create Weight (" + this.termStates.topReaderContext + ") is not the same as the current reader's top-reader (" + ReaderUtil.getTopLevelContext(context),
    );
    const termsEnum = this.getTermsEnum(context);
    if (termsEnum === null) {
      return null;
    }
    const docs = termsEnum.postings(acceptDocs, null, this.needsScores ? PostingsEnum.FREQS : PostingsEnum.NONE);
    lassert(() => docs !== null);
    return new TermScorer(this, docs!, this.similarity.simScorer(this.stats, context));
  }

  /** Returns a {@link TermsEnum} positioned at this weights Term or null if the term does not exist in the given context */
  private getTermsEnum(context: LeafReaderContext): TermsEnum | null {
    const term = this.query.getTerm();
    const state = this.termStates.get(context.ord);
    if (state === null) {
      // term is not present in that reader
      lassert(() => this.termNotInReader(context.reader(), term), () => "no termstate found but term exists in reader term=" + term);
      return null;
    }
    // TODO should we reuse the TermsEnum here?
    const termsEnum = context.reader().terms(term.field())!.iterator();
    termsEnum.seekExact(term.bytes(), state);
    return termsEnum;
  }

  private termNotInReader(reader: LeafReader, term: Term): boolean {
    // only called from assert
    return reader.docFreq(term) === 0;
  }

  explain(context: LeafReaderContext, doc: number): Explanation {
    const scorer = this.scorer(context, context.reader().getLiveDocs());
    if (scorer !== null) {
      const newDoc = scorer.advance(doc);
      if (newDoc === doc) {
        const freq = scorer.freq();
        const docScorer = this.similarity.simScorer(this.stats, context);
        const freqExplanation = Explanation.match(freq, "termFreq=" + floatToString(freq));
        const scoreExplanation = docScorer.explain(doc, freqExplanation);
        return Explanation.match(scoreExplanation.getValue(), "weight(" + this.getQuery() + " in " + doc + ") [" + this.similarity.constructor.name + "], result of:", scoreExplanation);
      }
    }
    return Explanation.noMatch("no matching term");
  }
}
