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

// Port of org.apache.lucene.search.similarities.TFIDFSimilarity (Lucene 5.2.1).
// Every Java float operation is rounded with Math.fround; Java long counters are numbers, norm values are bigint.

import type { FieldInvertState } from "../../index/FieldInvertState.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { NumericDocValues } from "../../index/NumericDocValues.js";
import type { BytesRef } from "../../util/BytesRef.js";
import { floatToString as fs } from "../../util/JavaNumbers.js";
import type { CollectionStatistics } from "../CollectionStatistics.js";
import { Explanation } from "../Explanation.js";
import type { TermStatistics } from "../TermStatistics.js";
import { SimScorer, SimWeight, Similarity } from "./Similarity.js";

const f = Math.fround;

/**
 * Implementation of {@link Similarity} with the Vector Space Model.
 * See the Java documentation for the formulas.
 */
export abstract class TFIDFSimilarity extends Similarity {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  constructor() {
    super();
  }

  /** Computes a score factor based on the fraction of all query terms that a document contains. */
  abstract override coord(overlap: number, maxOverlap: number): number;

  /** Computes the normalization value for a query given the sum of the squared weights of each of the query terms. */
  abstract override queryNorm(sumOfSquaredWeights: number): number;

  /** Computes a score factor based on a term or phrase's frequency in a document. */
  abstract tf(freq: number): number;

  /** Computes a score factor for a simple term and returns an explanation for that score. */
  idfExplain(collectionStats: CollectionStatistics, termStats: TermStatistics): Explanation;
  /** Computes a score factor for a phrase. */
  idfExplain(collectionStats: CollectionStatistics, termStats: readonly TermStatistics[]): Explanation;
  idfExplain(collectionStats: CollectionStatistics, termStats: TermStatistics | readonly TermStatistics[]): Explanation {
    if (!Array.isArray(termStats)) {
      const ts = termStats as TermStatistics;
      const df = ts.docFreq();
      const max = collectionStats.maxDoc();
      const idf = this.idf(df, max);
      return Explanation.match(idf, "idf(docFreq=" + df + ", maxDocs=" + max + ")");
    }
    const max = collectionStats.maxDoc();
    let idf = 0.0;
    const subs: Explanation[] = [];
    for (const stat of termStats as readonly TermStatistics[]) {
      const df = stat.docFreq();
      const termIdf = this.idf(df, max);
      subs.push(Explanation.match(termIdf, "idf(docFreq=" + df + ", maxDocs=" + max + ")"));
      idf = f(idf + termIdf);
    }
    return Explanation.match(idf, "idf(), sum of:", subs);
  }

  /** Computes a score factor based on a term's document frequency (the number of documents which contain the term). */
  abstract idf(docFreq: number, numDocs: number): number;

  /** Compute an index-time normalization value for this field instance. */
  abstract lengthNorm(state: FieldInvertState): number;

  computeNorm(state: FieldInvertState): bigint {
    const normValue = this.lengthNorm(state);
    return this.encodeNormValue(normValue);
  }

  /** Decodes a normalization factor stored in an index. */
  abstract decodeNormValue(norm: bigint): number;

  /** Encodes a normalization factor for storage in an index. */
  abstract encodeNormValue(f: number): bigint;

  /** Computes the amount of a sloppy phrase match, based on an edit distance. */
  abstract sloppyFreq(distance: number): number;

  /** Calculate a scoring factor based on the data in the payload. */
  abstract scorePayload(doc: number, start: number, end: number, payload: BytesRef | null): number;

  computeWeight(queryBoost: number, collectionStats: CollectionStatistics, ...termStats: TermStatistics[]): SimWeight {
    const idf = termStats.length === 1 ? this.idfExplain(collectionStats, termStats[0]!) : this.idfExplain(collectionStats, termStats);
    return new IDFStats(collectionStats.field(), idf, queryBoost);
  }

  simScorer(stats: SimWeight, context: LeafReaderContext): SimScorer {
    const idfstats = stats as IDFStats;
    return new TFIDFSimScorer(this, idfstats, context.reader().getNormValues(idfstats.field));
  }

  /** @internal */
  explainQuery(stats: IDFStats): Explanation {
    const subs: Explanation[] = [];

    const boostExpl = Explanation.match(stats.queryBoost, "boost");
    if (stats.queryBoost !== 1.0) subs.push(boostExpl);
    subs.push(stats.idf);

    const queryNormExpl = Explanation.match(stats.queryNorm, "queryNorm");
    subs.push(queryNormExpl);

    return Explanation.match(f(f(boostExpl.getValue() * stats.idf.getValue()) * queryNormExpl.getValue()), "queryWeight, product of:", subs);
  }

  /** @internal */
  explainField(doc: number, freq: Explanation, stats: IDFStats, norms: NumericDocValues | null): Explanation {
    const tfExplanation = Explanation.match(this.tf(freq.getValue()), "tf(freq=" + fs(freq.getValue()) + "), with freq of:", freq);

    const fieldNormExpl = Explanation.match(norms !== null ? this.decodeNormValue(norms.get(doc)) : 1.0, "fieldNorm(doc=" + doc + ")");

    return Explanation.match(
      f(f(tfExplanation.getValue() * stats.idf.getValue()) * fieldNormExpl.getValue()),
      "fieldWeight in " + doc + ", product of:",
      tfExplanation,
      stats.idf,
      fieldNormExpl,
    );
  }

  /** @internal */
  explainScore(doc: number, freq: Explanation, stats: IDFStats, norms: NumericDocValues | null): Explanation {
    const queryExpl = this.explainQuery(stats);
    const fieldExpl = this.explainField(doc, freq, stats, norms);
    if (queryExpl.getValue() === 1.0) {
      return fieldExpl;
    }

    return Explanation.match(f(queryExpl.getValue() * fieldExpl.getValue()), "score(doc=" + doc + ",freq=" + fs(freq.getValue()) + "), product of:", queryExpl, fieldExpl);
  }
}

class TFIDFSimScorer extends SimScorer {
  private readonly weightValue: number;

  constructor(
    private readonly outer: TFIDFSimilarity,
    private readonly stats: IDFStats,
    private readonly norms: NumericDocValues | null,
  ) {
    super();
    this.weightValue = stats.value;
  }

  score(doc: number, freq: number): number {
    const raw = f(this.outer.tf(freq) * this.weightValue); // compute tf(f)*weight

    return this.norms === null ? raw : f(raw * this.outer.decodeNormValue(this.norms.get(doc))); // normalize for field
  }

  computeSlopFactor(distance: number): number {
    return this.outer.sloppyFreq(distance);
  }

  computePayloadFactor(doc: number, start: number, end: number, payload: BytesRef | null): number {
    return this.outer.scorePayload(doc, start, end, payload);
  }

  override explain(doc: number, freq: Explanation): Explanation {
    return this.outer.explainScore(doc, freq, this.stats, this.norms);
  }
}

/** Collection statistics for the TF-IDF model. The only statistic of interest to this model is idf. */
class IDFStats extends SimWeight {
  readonly field: string;
  /** The idf and its explanation */
  readonly idf: Explanation;
  queryNorm = 0;
  queryWeight: number;
  readonly queryBoost: number;
  value = 0;

  constructor(field: string, idf: Explanation, queryBoost: number) {
    super();
    // TODO: Validate?
    this.field = field;
    this.idf = idf;
    this.queryBoost = f(queryBoost);
    this.queryWeight = f(idf.getValue() * this.queryBoost); // compute query weight
  }

  getValueForNormalization(): number {
    // TODO: (sorta LUCENE-1907) make non-static class and expose this squaring via a nice method to subclasses?
    return f(this.queryWeight * this.queryWeight); // sum of squared weights
  }

  normalize(queryNorm: number, topLevelBoost: number): void {
    this.queryNorm = f(queryNorm * topLevelBoost);
    this.queryWeight = f(this.queryWeight * this.queryNorm); // normalize query weight
    this.value = f(this.queryWeight * this.idf.getValue()); // idf for document
  }
}
