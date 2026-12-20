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

// Port of org.apache.lucene.search.similarities.Similarity (Lucene 5.2.1).
// Deviations: Java float is a JS number rounded with Math.fround after every operation; norms are Java longs (bigint);
// Similarity.SimScorer / Similarity.SimWeight nested classes are exported top-level (SimScorer, SimWeight).

import type { FieldInvertState } from "../../index/FieldInvertState.js";
import type { LeafReaderContext } from "../../index/LeafReaderContext.js";
import type { BytesRef } from "../../util/BytesRef.js";
import { floatToString as floatStr } from "../../util/JavaNumbers.js";
import type { CollectionStatistics } from "../CollectionStatistics.js";
import { Explanation } from "../Explanation.js";
import type { TermStatistics } from "../TermStatistics.js";

/**
 * Similarity defines the components of Lucene scoring.
 * <p>Expert: Scoring API.
 * @lucene.experimental
 */
export abstract class Similarity {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  constructor() {}

  /** Hook to integrate coordinate-level matching. By default this is disabled (returns <code>1</code>), as with most modern models this will only skew performance, but some implementations such as {@link TFIDFSimilarity} override this. */
  coord(_overlap: number, _maxOverlap: number): number {
    return 1.0;
  }

  /** Computes the normalization value for a query given the sum of the normalized weights {@link SimWeight#getValueForNormalization()} of each of the query terms. This value is passed back to the weight ({@link SimWeight#normalize(float, float)} of each query term, to provide a hook to attempt to make scores from different queries comparable. */
  queryNorm(_valueForNormalization: number): number {
    return 1.0;
  }

  /** Computes the normalization value for a field, given the accumulated state of term processing for this field (see {@link FieldInvertState}). Returns a Java long (bigint). */
  abstract computeNorm(state: FieldInvertState): bigint;

  /** Compute any collection-level weight (e.g. IDF, average document length, etc) needed for scoring a query. */
  abstract computeWeight(queryBoost: number, collectionStats: CollectionStatistics, ...termStats: TermStatistics[]): SimWeight;

  /** Creates a new {@link SimScorer} to score matching documents from a segment of the inverted index. */
  abstract simScorer(weight: SimWeight, context: LeafReaderContext): SimScorer;
}

/** API for scoring "sloppy" queries such as {@link TermQuery}, {@link SpanQuery}, and {@link PhraseQuery}. */
export abstract class SimScorer {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  constructor() {}

  /** Score a single document */
  abstract score(doc: number, freq: number): number;

  /** Computes the amount of a sloppy phrase match, based on an edit distance. */
  abstract computeSlopFactor(distance: number): number;

  /** Calculate a scoring factor based on the data in the payload. */
  abstract computePayloadFactor(doc: number, start: number, end: number, payload: BytesRef | null): number;

  /** Explain the score for a single document */
  explain(doc: number, freq: Explanation): Explanation {
    return Explanation.match(this.score(doc, freq.getValue()), "score(doc=" + doc + ",freq=" + floatStr(freq.getValue()) + "), with freq of:", [freq]);
  }
}

/** Stores the weight for a query across the indexed collection. */
export abstract class SimWeight {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  constructor() {}

  /** The value for normalization of contained query clauses (e.g. sum of squared weights). */
  abstract getValueForNormalization(): number;

  /** Assigns the query normalization factor and boost from parent queries to this. */
  abstract normalize(queryNorm: number, topLevelBoost: number): void;
}

