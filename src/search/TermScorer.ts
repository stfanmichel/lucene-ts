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

// Port of org.apache.lucene.search.TermScorer (Lucene 5.2.1).

import type { PostingsEnum } from "../index/PostingsEnum.js";
import { lassert } from "../util/assertions.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import { Scorer } from "./Scorer.js";
import type { SimScorer } from "./similarities/Similarity.js";
import type { Weight } from "./Weight.js";

/** Expert: A <code>Scorer</code> for documents matching a <code>Term</code>. */
export class TermScorer extends Scorer {
  private readonly postingsEnum: PostingsEnum;
  private readonly docScorer: SimScorer;

  /**
   * Construct a <code>TermScorer</code>.
   * @param weight The weight of the <code>Term</code> in the query.
   * @param td An iterator over the documents matching the <code>Term</code>.
   * @param docScorer The <code>Similarity.SimScorer</code> implementation to be used for score computations.
   * @internal package-private in Java
   */
  constructor(weight: Weight, td: PostingsEnum, docScorer: SimScorer) {
    super(weight);
    this.docScorer = docScorer;
    this.postingsEnum = td;
  }

  docID(): number {
    return this.postingsEnum.docID();
  }

  freq(): number {
    return this.postingsEnum.freq();
  }

  /** Advances to the next document matching the query. */
  nextDoc(): number {
    return this.postingsEnum.nextDoc();
  }

  score(): number {
    lassert(() => this.docID() !== DocIdSetIterator.NO_MORE_DOCS);
    return this.docScorer.score(this.postingsEnum.docID(), this.postingsEnum.freq());
  }

  /** Advances to the first match beyond the current whose document number is greater than or equal to a given target. */
  advance(target: number): number {
    return this.postingsEnum.advance(target);
  }

  cost(): number {
    return this.postingsEnum.cost();
  }

  /** Returns a string representation of this <code>TermScorer</code>. */
  override toString(): string {
    return "scorer(" + this.weight + ")[" + this.constructor.name + "]";
  }
}
