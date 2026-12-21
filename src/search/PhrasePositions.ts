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

// Port of org.apache.lucene.search.PhrasePositions (Lucene 5.2.1).

import type { PostingsEnum } from "../index/PostingsEnum.js";
import type { Term } from "../index/Term.js";

/** Position of a term in a document that takes into account the term offset within the phrase. */
export class PhrasePositions {
  position = 0; // position in doc
  count = 0; // remaining pos in this doc
  offset: number; // position in phrase
  readonly ord: number; // unique across all PhrasePositions instances
  readonly postings: PostingsEnum; // stream of docs & positions
  next: PhrasePositions | null = null; // used to make lists
  rptGroup = -1; // >=0 indicates that this is a repeating PP
  rptInd = 0; // index in the rptGroup
  readonly terms: readonly Term[] | null; // for repetitions initialization

  constructor(postings: PostingsEnum, o: number, ord: number, terms: readonly Term[] | null) {
    this.postings = postings;
    this.offset = o;
    this.ord = ord;
    this.terms = terms;
  }

  /** @internal final in Java */
  firstPosition(): void {
    this.count = this.postings.freq(); // read first pos
    this.nextPosition();
  }

  /** Go to next location of this term current document, and set <code>position</code> as <code>location - offset</code>, so that a matching exact phrase is easily identified when all PhrasePositions have exactly the same <code>position</code>. */
  nextPosition(): boolean {
    if (this.count-- > 0) {
      // read subsequent pos's
      this.position = this.postings.nextPosition() - this.offset;
      return true;
    } else return false;
  }

  toString(): string {
    let s = "o:" + this.offset + " p:" + this.position + " c:" + this.count;
    if (this.rptGroup >= 0) {
      s += " rpt:" + this.rptGroup + ",i" + this.rptInd;
    }
    return s;
  }
}
