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

// Port of org.apache.lucene.util.QueryBuilder (Lucene 5.2.1).

import { AssertionError, IllegalArgumentException } from "../errors.js";
import { CachingTokenFilter } from "../analysis/CachingTokenFilter.js";
import type { Analyzer } from "../analysis/Analyzer.js";
import type { TokenStream } from "../analysis/TokenStream.js";
import { PositionIncrementAttribute } from "../analysis/tokenattributes/PositionIncrementAttribute.js";
import { TermToBytesRefAttribute } from "../analysis/tokenattributes/TermToBytesRefAttribute.js";
import { Term } from "../index/Term.js";
import { Occur } from "../search/BooleanClause.js";
import { BooleanQuery } from "../search/BooleanQuery.js";
import { MultiPhraseQuery } from "../search/MultiPhraseQuery.js";
import { PhraseQuery } from "../search/PhraseQuery.js";
import type { Query } from "../search/Query.js";
import { TermQuery } from "../search/TermQuery.js";
import { lassert } from "./assertions.js";
import { BytesRef } from "./BytesRef.js";

/** Creates queries from the {@link Analyzer} chain. */
export class QueryBuilder {
  private analyzer: Analyzer;
  private enablePositionIncrements = true;

  /** Creates a new QueryBuilder using the given analyzer. */
  constructor(analyzer: Analyzer) {
    this.analyzer = analyzer;
  }

  /** Creates a boolean query from the query text (operator SHOULD by default; only SHOULD or MUST are allowed). */
  createBooleanQuery(field: string, queryText: string, operator: Occur = Occur.SHOULD): Query | null {
    if (operator !== Occur.SHOULD && operator !== Occur.MUST) {
      throw new IllegalArgumentException("invalid operator: only SHOULD or MUST are allowed");
    }
    return this.createFieldQuery(this.analyzer, operator, field, queryText, false, 0);
  }

  /** Creates a phrase query from the query text. */
  createPhraseQuery(field: string, queryText: string, phraseSlop = 0): Query | null {
    return this.createFieldQuery(this.analyzer, Occur.MUST, field, queryText, true, phraseSlop);
  }

  /** Creates a minimum-should-match query from the query text. */
  createMinShouldMatchQuery(field: string, queryText: string, fraction: number): Query | null {
    if (Number.isNaN(fraction) || fraction < 0 || fraction > 1) {
      throw new IllegalArgumentException("fraction should be >= 0 and <= 1");
    }
    // a fraction of 1 is a boolean query with only MUST clauses
    if (fraction === 1) return this.createBooleanQuery(field, queryText, Occur.MUST);
    const query = this.createFieldQuery(this.analyzer, Occur.SHOULD, field, queryText, false, 0);
    if (query instanceof BooleanQuery) {
      query.setMinimumNumberShouldMatch(Math.trunc(Math.fround(Math.fround(fraction) * query.clauses().length)));
    }
    return query;
  }

  /** Returns the analyzer. */
  getAnalyzer(): Analyzer {
    return this.analyzer;
  }

  /** Sets the analyzer used to tokenize text. */
  setAnalyzer(analyzer: Analyzer): void {
    this.analyzer = analyzer;
  }

  /** Returns true if position increments are enabled. */
  getEnablePositionIncrements(): boolean {
    return this.enablePositionIncrements;
  }

  /** Set to <code>true</code> to enable position increments in result query. */
  setEnablePositionIncrements(enable: boolean): void {
    this.enablePositionIncrements = enable;
  }

  /** Creates a query from the analysis chain. */
  protected createFieldQuery(analyzer: Analyzer, operator: Occur, field: string, queryText: string, quoted: boolean, phraseSlop: number): Query | null {
    lassert(() => operator === Occur.SHOULD || operator === Occur.MUST);

    // Use the analyzer to get all the tokens, and then build a TermQuery, PhraseQuery, or nothing based on the term count
    const source: TokenStream = analyzer.tokenStream(field, queryText);
    try {
      const stream = new CachingTokenFilter(source);
      try {
        const termAtt = stream.getAttribute(TermToBytesRefAttribute);
        const posIncAtt = stream.addAttribute(PositionIncrementAttribute);

        if (termAtt === null) return null;

        let numTokens = 0;
        let positionCount = 0;
        let hasSynonyms = false;

        stream.reset();
        while (stream.incrementToken()) {
          numTokens++;
          const positionIncrement = posIncAtt.getPositionIncrement();
          if (positionIncrement !== 0) positionCount += positionIncrement;
          else hasSynonyms = true;
        }

        if (numTokens === 0) return null;
        else if (numTokens === 1) return this.analyzeTerm(field, stream);
        else if (quoted && positionCount > 1) {
          // phrase
          if (hasSynonyms) return this.analyzeMultiPhrase(field, stream, phraseSlop); // complex phrase with synonyms
          return this.analyzePhrase(field, stream, phraseSlop); // simple phrase
        } else {
          // boolean
          if (positionCount === 1) return this.analyzeBoolean(field, stream); // only one position, with synonyms
          return this.analyzeMultiBoolean(field, stream, operator); // complex case: multiple positions
        }
      } finally {
        stream.close();
      }
    } finally {
      source.close();
    }
  }

  /** Creates simple term query from the cached tokenstream contents */
  private analyzeTerm(field: string, stream: TokenStream): Query {
    const termAtt = stream.getAttribute(TermToBytesRefAttribute)!;
    const bytes = termAtt.getBytesRef();

    stream.reset();
    if (!stream.incrementToken()) throw new AssertionError();
    termAtt.fillBytesRef();
    return this.newTermQuery(new Term(field, BytesRef.deepCopyOf(bytes)));
  }

  /** Creates simple boolean query from the cached tokenstream contents */
  private analyzeBoolean(field: string, stream: TokenStream): Query {
    const q = this.newBooleanQuery(true);
    const termAtt = stream.getAttribute(TermToBytesRefAttribute)!;
    const bytes = termAtt.getBytesRef();

    stream.reset();
    while (stream.incrementToken()) {
      termAtt.fillBytesRef();
      const currentQuery = this.newTermQuery(new Term(field, BytesRef.deepCopyOf(bytes)));
      q.add(currentQuery, Occur.SHOULD);
    }
    return q;
  }

  /** Creates complex boolean query from the cached tokenstream contents */
  private analyzeMultiBoolean(field: string, stream: TokenStream, operator: Occur): Query {
    const q = this.newBooleanQuery(false);
    let currentQuery: Query | null = null;

    const termAtt = stream.getAttribute(TermToBytesRefAttribute)!;
    const bytes = termAtt.getBytesRef();
    const posIncrAtt = stream.getAttribute(PositionIncrementAttribute)!;

    stream.reset();
    while (stream.incrementToken()) {
      termAtt.fillBytesRef();
      if (posIncrAtt.getPositionIncrement() === 0) {
        if (!(currentQuery instanceof BooleanQuery)) {
          const t = currentQuery;
          currentQuery = this.newBooleanQuery(true);
          (currentQuery as BooleanQuery).add(t!, Occur.SHOULD);
        }
        (currentQuery as BooleanQuery).add(this.newTermQuery(new Term(field, BytesRef.deepCopyOf(bytes))), Occur.SHOULD);
      } else {
        if (currentQuery !== null) q.add(currentQuery, operator);
        currentQuery = this.newTermQuery(new Term(field, BytesRef.deepCopyOf(bytes)));
      }
    }
    q.add(currentQuery!, operator);
    return q;
  }

  /** Creates simple phrase query from the cached tokenstream contents */
  private analyzePhrase(field: string, stream: TokenStream, slop: number): Query {
    const pq = this.newPhraseQuery();
    pq.setSlop(slop);

    const termAtt = stream.getAttribute(TermToBytesRefAttribute)!;
    const bytes = termAtt.getBytesRef();
    const posIncrAtt = stream.getAttribute(PositionIncrementAttribute)!;
    let position = -1;

    stream.reset();
    while (stream.incrementToken()) {
      termAtt.fillBytesRef();
      if (this.enablePositionIncrements) {
        position += posIncrAtt.getPositionIncrement();
        pq.add(new Term(field, BytesRef.deepCopyOf(bytes)), position);
      } else {
        pq.add(new Term(field, BytesRef.deepCopyOf(bytes)));
      }
    }
    return pq;
  }

  /** Creates complex phrase query from the cached tokenstream contents */
  private analyzeMultiPhrase(field: string, stream: TokenStream, slop: number): Query {
    const mpq = this.newMultiPhraseQuery();
    mpq.setSlop(slop);

    const termAtt = stream.getAttribute(TermToBytesRefAttribute)!;
    const bytes = termAtt.getBytesRef();
    const posIncrAtt = stream.getAttribute(PositionIncrementAttribute)!;
    let position = -1;

    let multiTerms: Term[] = [];
    stream.reset();
    while (stream.incrementToken()) {
      termAtt.fillBytesRef();
      const positionIncrement = posIncrAtt.getPositionIncrement();

      if (positionIncrement > 0 && multiTerms.length > 0) {
        if (this.enablePositionIncrements) mpq.add(multiTerms, position);
        else mpq.add(multiTerms);
        multiTerms = [];
      }
      position += positionIncrement;
      multiTerms.push(new Term(field, BytesRef.deepCopyOf(bytes)));
    }

    if (this.enablePositionIncrements) mpq.add(multiTerms, position);
    else mpq.add(multiTerms);
    return mpq;
  }

  /** Builds a new BooleanQuery instance. */
  protected newBooleanQuery(disableCoord: boolean): BooleanQuery {
    return new BooleanQuery(disableCoord);
  }

  /** Builds a new TermQuery instance. */
  protected newTermQuery(term: Term): Query {
    return new TermQuery(term);
  }

  /** Builds a new PhraseQuery instance. */
  protected newPhraseQuery(): PhraseQuery {
    return new PhraseQuery();
  }

  /** Builds a new MultiPhraseQuery instance. */
  protected newMultiPhraseQuery(): MultiPhraseQuery {
    return new MultiPhraseQuery();
  }
}
