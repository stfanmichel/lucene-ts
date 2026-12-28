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

// Port of org.apache.lucene.search.spans.SpanWeight (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { IllegalStateException } from "../../errors.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { Term } from "../../index/Term.js";
import { TermContext } from "../../index/TermContext.js";
import type { Bits } from "../../util/Bits.js";
import { floatToString } from "../../util/JavaNumbers.js";
import { Explanation } from "../Explanation.js";
import type { IndexSearcher } from "../IndexSearcher.js";
import type { Scorer } from "../Scorer.js";
import type { SimWeight, Similarity } from "../similarities/Similarity.js";
import { addTerm } from "../termSet.js";
import type { TermStatistics } from "../TermStatistics.js";
import { Weight } from "../Weight.js";
import type { SpanQuery } from "./SpanQuery.js";
import { SpanScorer } from "./SpanScorer.js";
import { TermContextMap } from "./TermContextMap.js";

/** Expert-only. Public for use by other weight implementations */
export class SpanWeight extends Weight {
  protected readonly similarity: Similarity;
  protected readonly termContexts: TermContextMap;
  protected readonly query: SpanQuery;
  protected stats: SimWeight | null = null;

  constructor(query: SpanQuery, searcher: IndexSearcher, needsScores: boolean) {
    super(query);
    this.similarity = searcher.getSimilarity(needsScores);
    this.query = query;

    this.termContexts = new TermContextMap();
    const termSet = new Set<Term>();
    query.extractTerms(termSet);
    // Java: TreeSet<Term> (dedup + natural order)
    const terms: Term[] = [];
    const seen = new Set<Term>();
    for (const t of termSet) if (addTerm(seen, t)) terms.push(t);
    terms.sort((a, b) => a.compareTo(b));
    const context = searcher.getTopReaderContext();
    const termStats: TermStatistics[] = new Array<TermStatistics>(terms.length);
    let i = 0;
    for (const term of terms) {
      const state = TermContext.build(context, term);
      termStats[i] = searcher.termStatistics(term, state);
      this.termContexts.put(term, state);
      i++;
    }
    const field = query.getField();
    if (field !== null) {
      this.stats = this.similarity.computeWeight(query.getBoost(), searcher.collectionStatistics(field), ...termStats);
    }
  }

  extractTerms(terms: Set<Term>): void {
    this.query.extractTerms(terms);
  }

  getValueForNormalization(): number {
    return this.stats === null ? 1.0 : this.stats.getValueForNormalization();
  }

  normalize(queryNorm: number, topLevelBoost: number): void {
    if (this.stats !== null) {
      this.stats.normalize(queryNorm, topLevelBoost);
    }
  }

  scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
    if (this.stats === null) {
      return null;
    }

    const terms = context.reader().terms(this.query.getField()!);
    if (terms !== null && terms.hasPositions() === false) {
      throw new IllegalStateException('field "' + this.query.getField() + '" was indexed without position data; cannot run SpanQuery (query=' + this.query + ")");
    }

    const spans = this.query.getSpans(context, acceptDocs, this.termContexts);
    return spans === null ? null : new SpanScorer(spans, this, this.similarity.simScorer(this.stats, context));
  }

  explain(context: LeafReaderContext, doc: number): Explanation {
    const scorer = this.scorer(context, context.reader().getLiveDocs()) as SpanScorer | null;
    if (scorer !== null) {
      const newDoc = scorer.advance(doc);
      if (newDoc === doc) {
        const freq = scorer.sloppyFreq();
        const docScorer = this.similarity.simScorer(this.stats!, context);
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
