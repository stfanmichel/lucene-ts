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

// Port of org.apache.lucene.search.ExactPhraseScorer (Lucene 5.2.1).

import type { PostingsEnum } from "../index/PostingsEnum.js";
import { ConjunctionDISI } from "./ConjunctionDISI.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import type { PostingsAndFreq } from "./PhraseQuery.js";
import { Scorer } from "./Scorer.js";
import type { SimScorer } from "./similarities/Similarity.js";
import { TwoPhaseIterator } from "./TwoPhaseIterator.js";
import type { Weight } from "./Weight.js";

class PostingsAndPosition {
  readonly postings: PostingsEnum;
  readonly offset: number;
  freq = 0;
  upTo = 0;
  pos = 0;

  constructor(postings: PostingsEnum, offset: number) {
    this.postings = postings;
    this.offset = offset;
  }
}

/** Scorer for exact phrase queries (slop = 0). */
export class ExactPhraseScorer extends Scorer {
  private readonly conjunction: ConjunctionDISI;
  private readonly postings: PostingsAndPosition[];
  private freq_ = 0;
  private readonly docScorer: SimScorer;
  private readonly needsScores: boolean;

  constructor(weight: Weight, postings: readonly PostingsAndFreq[], docScorer: SimScorer, needsScores: boolean) {
    super(weight);
    this.docScorer = docScorer;
    this.needsScores = needsScores;

    const iterators: DocIdSetIterator[] = [];
    const postingsAndPositions: PostingsAndPosition[] = [];
    for (const posting of postings) {
      iterators.push(posting.postings);
      postingsAndPositions.push(new PostingsAndPosition(posting.postings, posting.position));
    }
    this.conjunction = ConjunctionDISI.intersect(iterators);
    this.postings = postingsAndPositions;
  }

  override asTwoPhaseIterator(): TwoPhaseIterator {
    const self = this;
    return new (class extends TwoPhaseIterator {
      constructor() {
        super(self.conjunction);
      }

      matches(): boolean {
        return self.phraseFreq() > 0;
      }
    })();
  }

  private doNext(doc: number): number {
    for (; ; doc = this.conjunction.nextDoc()) {
      if (doc === DocIdSetIterator.NO_MORE_DOCS || this.phraseFreq() > 0) {
        return doc;
      }
    }
  }

  nextDoc(): number {
    return this.doNext(this.conjunction.nextDoc());
  }

  advance(target: number): number {
    return this.doNext(this.conjunction.advance(target));
  }

  override toString(): string {
    return "ExactPhraseScorer(" + this.weight + ")";
  }

  freq(): number {
    return this.freq_;
  }

  docID(): number {
    return this.conjunction.docID();
  }

  score(): number {
    return this.docScorer.score(this.docID(), this.freq_);
  }

  private static advancePosition(posting: PostingsAndPosition, target: number): boolean {
    while (posting.pos < target) {
      if (posting.upTo === posting.freq) {
        return false;
      } else {
        posting.pos = posting.postings.nextPosition();
        posting.upTo += 1;
      }
    }
    return true;
  }

  private phraseFreq(): number {
    // reset state
    const postings = this.postings;
    for (const posting of postings) {
      posting.freq = posting.postings.freq();
      posting.pos = posting.postings.nextPosition();
      posting.upTo = 1;
    }

    let freq = 0;
    const lead = postings[0]!;

    advanceHead: while (true) {
      const phrasePos = lead.pos - lead.offset;
      for (let j = 1; j < postings.length; ++j) {
        const posting = postings[j]!;
        const expectedPos = phrasePos + posting.offset;

        // advance up to the same position as the lead
        if (ExactPhraseScorer.advancePosition(posting, expectedPos) === false) {
          break advanceHead;
        }

        if (posting.pos !== expectedPos) {
          // we advanced too far
          if (ExactPhraseScorer.advancePosition(lead, posting.pos - posting.offset + lead.offset)) {
            continue advanceHead;
          } else {
            break advanceHead;
          }
        }
      }

      freq += 1;
      if (this.needsScores === false) {
        break;
      }
      if (lead.upTo === lead.freq) {
        break;
      }
      lead.pos = lead.postings.nextPosition();
      lead.upTo += 1;
    }

    return (this.freq_ = freq);
  }

  cost(): number {
    return this.conjunction.cost();
  }
}
