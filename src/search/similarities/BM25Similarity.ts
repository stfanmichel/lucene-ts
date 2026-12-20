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

// Port of org.apache.lucene.search.similarities.BM25Similarity (Lucene 5.2.1).
// Every Java float operation is rounded with Math.fround; Java long counters are numbers, norm values are bigint.

import type { FieldInvertState } from "../../index/FieldInvertState.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { NumericDocValues } from "../../index/NumericDocValues.js";
import type { BytesRef } from "../../util/BytesRef.js";
import { floatToString as fs } from "../../util/JavaNumbers.js";
import { SmallFloat } from "../../util/SmallFloat.js";
import type { CollectionStatistics } from "../CollectionStatistics.js";
import { Explanation } from "../Explanation.js";
import type { TermStatistics } from "../TermStatistics.js";
import { SimScorer, SimWeight, Similarity } from "./Similarity.js";

const f = Math.fround;

/** Cache of decoded bytes. */
const NORM_TABLE: number[] = new Array<number>(256);
for (let i = 0; i < 256; i++) {
  const x = SmallFloat.byte315ToFloat(i);
  NORM_TABLE[i] = f(1.0 / f(x * x));
}

/**
 * BM25 Similarity. Introduced in Stephen E. Robertson, Steve Walker, Susan Jones, Micheline Hancock-Beaulieu, and
 * Mike Gatford. Okapi at TREC-3. In Proceedings of the Third <b>T</b>ext <b>RE</b>trieval <b>C</b>onference (TREC 1994).
 * @lucene.experimental
 */
export class BM25Similarity extends Similarity {
  private readonly k1: number;
  private readonly b: number;

  /** BM25 with the supplied parameter values (floats). Defaults: k1 = 1.2, b = 0.75. */
  constructor(k1: number = 1.2, b: number = 0.75) {
    super();
    this.k1 = f(k1);
    this.b = f(b);
  }

  /** Implemented as <code>log(1 + (numDocs - docFreq + 0.5)/(docFreq + 0.5))</code>. */
  protected idf(docFreq: number, numDocs: number): number {
    return f(Math.log(1 + (numDocs - docFreq + 0.5) / (docFreq + 0.5)));
  }

  /** Implemented as <code>1 / (distance + 1)</code>. */
  /** @internal protected in Java; public here so that the SimScorer (an inner class in Java) can call it */
  sloppyFreq(distance: number): number {
    return f(1.0 / f(distance + 1));
  }

  /** The default implementation returns <code>1</code> */
  /** @internal protected in Java; public here so that the SimScorer (an inner class in Java) can call it */
  scorePayload(_doc: number, _start: number, _end: number, _payload: BytesRef | null): number {
    return 1;
  }

  /** The default implementation computes the average as <code>sumTotalTermFreq / maxDoc</code>, or returns <code>1</code> if the index does not store sumTotalTermFreq (Lucene 3.x indexes or any field that omits frequency information). */
  protected avgFieldLength(collectionStats: CollectionStatistics): number {
    const sumTotalTermFreq = collectionStats.sumTotalTermFreq();
    if (sumTotalTermFreq <= 0) {
      return 1.0; // field does not exist, or stat is unsupported
    } else {
      return f(sumTotalTermFreq / collectionStats.maxDoc());
    }
  }

  /** The default implementation encodes <code>boost / sqrt(length)</code> with {@link SmallFloat#floatToByte315(float)}. This is compatible with Lucene's default implementation. Returns the signed Java byte. */
  protected encodeNormValue(boost: number, fieldLength: number): number {
    return (SmallFloat.floatToByte315(f(f(boost) / f(Math.sqrt(fieldLength)))) << 24) >> 24;
  }

  /** The default implementation returns <code>1 / f<sup>2</sup></code> where <code>f</code> is {@link SmallFloat#byte315ToFloat(byte)}. */
  protected decodeNormValue(b: number): number {
    return NORM_TABLE[b & 0xff]!;
  }

  /** True if overlap tokens (tokens with a position of increment of zero) are discounted from the document's length. */
  protected discountOverlaps = true;

  /** Sets whether overlap tokens (Tokens with 0 position increment) are ignored when computing norm. By default this is true, meaning overlap tokens do not count when computing norms. */
  setDiscountOverlaps(v: boolean): void {
    this.discountOverlaps = v;
  }

  /** Returns true if overlap tokens are discounted from the document's length. */
  getDiscountOverlaps(): boolean {
    return this.discountOverlaps;
  }

  computeNorm(state: FieldInvertState): bigint {
    const numTerms = this.discountOverlaps ? state.getLength() - state.getNumOverlap() : state.getLength();
    return BigInt(this.encodeNormValue(state.getBoost(), numTerms));
  }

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
    const details: Explanation[] = [];
    for (const stat of termStats as readonly TermStatistics[]) {
      const df = stat.docFreq();
      const termIdf = this.idf(df, max);
      details.push(Explanation.match(termIdf, "idf(docFreq=" + df + ", maxDocs=" + max + ")"));
      idf = f(idf + termIdf);
    }
    return Explanation.match(idf, "idf(), sum of:", details);
  }

  computeWeight(queryBoost: number, collectionStats: CollectionStatistics, ...termStats: TermStatistics[]): SimWeight {
    const idf = termStats.length === 1 ? this.idfExplain(collectionStats, termStats[0]!) : this.idfExplain(collectionStats, termStats);

    const avgdl = this.avgFieldLength(collectionStats);

    // compute freq-independent part of bm25 equation across all norm values
    const cache = new Array<number>(256);
    for (let i = 0; i < cache.length; i++) {
      cache[i] = f(this.k1 * f(f(1 - this.b) + f(f(this.b * this.decodeNormValue((i << 24) >> 24)) / avgdl)));
    }
    return new BM25Stats(collectionStats.field(), idf, queryBoost, avgdl, cache);
  }

  simScorer(stats: SimWeight, context: LeafReaderContext): SimScorer {
    const bm25stats = stats as BM25Stats;
    return new BM25DocScorer(this, bm25stats, context.reader().getNormValues(bm25stats.field));
  }

  /** @internal */
  explainTFNorm(doc: number, freq: Explanation, stats: BM25Stats, norms: NumericDocValues | null): Explanation {
    const subs: Explanation[] = [];
    subs.push(freq);
    subs.push(Explanation.match(this.k1, "parameter k1"));
    if (norms === null) {
      subs.push(Explanation.match(0, "parameter b (norms omitted for field)"));
      return Explanation.match(f(f(freq.getValue() * f(this.k1 + 1)) / f(freq.getValue() + this.k1)), "tfNorm, computed from:", subs);
    } else {
      const doclen = this.decodeNormValue(Number(BigInt.asIntN(8, norms.get(doc))));
      subs.push(Explanation.match(this.b, "parameter b"));
      subs.push(Explanation.match(stats.avgdl, "avgFieldLength"));
      subs.push(Explanation.match(doclen, "fieldLength"));
      return Explanation.match(
        f(f(freq.getValue() * f(this.k1 + 1)) / f(freq.getValue() + f(this.k1 * f(f(1 - this.b) + f(f(this.b * doclen) / stats.avgdl))))),
        "tfNorm, computed from:",
        subs,
      );
    }
  }

  /** @internal */
  explainScore(doc: number, freq: Explanation, stats: BM25Stats, norms: NumericDocValues | null): Explanation {
    const boostExpl = Explanation.match(f(stats.queryBoost * stats.topLevelBoost), "boost");
    const subs: Explanation[] = [];
    if (boostExpl.getValue() !== 1.0) subs.push(boostExpl);
    subs.push(stats.idf);
    const tfNormExpl = this.explainTFNorm(doc, freq, stats, norms);
    subs.push(tfNormExpl);
    return Explanation.match(f(f(boostExpl.getValue() * stats.idf.getValue()) * tfNormExpl.getValue()), "score(doc=" + doc + ",freq=" + freq + "), product of:", subs);
  }

  override toString(): string {
    return "BM25(k1=" + fs(this.k1) + ",b=" + fs(this.b) + ")";
  }

  /** Returns the <code>k1</code> parameter */
  getK1(): number {
    return this.k1;
  }

  /** Returns the <code>b</code> parameter */
  getB(): number {
    return this.b;
  }
}

class BM25DocScorer extends SimScorer {
  private readonly weightValue: number; // boost * idf * (k1 + 1)
  private readonly cache: number[];

  constructor(
    private readonly outer: BM25Similarity,
    private readonly stats: BM25Stats,
    private readonly norms: NumericDocValues | null,
  ) {
    super();
    this.weightValue = f(stats.weight * f(outer.getK1() + 1));
    this.cache = stats.cache;
  }

  score(doc: number, freq: number): number {
    // if there are no norms, we act as if b=0
    const norm = this.norms === null ? this.outer.getK1() : this.cache[Number(BigInt.asUintN(8, this.norms.get(doc)))]!;
    return f(f(this.weightValue * freq) / f(freq + norm));
  }

  override explain(doc: number, freq: Explanation): Explanation {
    return this.outer.explainScore(doc, freq, this.stats, this.norms);
  }

  computeSlopFactor(distance: number): number {
    return this.outer.sloppyFreq(distance);
  }

  computePayloadFactor(doc: number, start: number, end: number, payload: BytesRef | null): number {
    return this.outer.scorePayload(doc, start, end, payload);
  }
}

/** Collection statistics for the BM25 model. */
class BM25Stats extends SimWeight {
  /** BM25's idf */
  readonly idf: Explanation;
  /** The average document length. */
  readonly avgdl: number;
  /** query boost */
  readonly queryBoost: number;
  /** weight (idf * boost) */
  weight = 0;
  /** field name, for pulling norms */
  readonly field: string;
  /** precomputed norm[256] with k1 * ((1 - b) + b * dl / avgdl) */
  readonly cache: number[];
  topLevelBoost = 0;

  constructor(field: string, idf: Explanation, queryBoost: number, avgdl: number, cache: number[]) {
    super();
    this.field = field;
    this.idf = idf;
    this.queryBoost = f(queryBoost);
    this.avgdl = avgdl;
    this.cache = cache;
  }

  getValueForNormalization(): number {
    // we return a TF-IDF like normalization to be nice, but we don't actually normalize ourselves.
    const queryWeight = f(this.idf.getValue() * this.queryBoost);
    return f(queryWeight * queryWeight);
  }

  normalize(_queryNorm: number, topLevelBoost: number): void {
    // we don't normalize with queryNorm at all, we just capture the top-level boost
    this.topLevelBoost = f(topLevelBoost);
    this.weight = f(f(this.idf.getValue() * this.queryBoost) * this.topLevelBoost);
  }
}
