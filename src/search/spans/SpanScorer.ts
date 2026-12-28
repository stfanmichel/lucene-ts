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

// Port of org.apache.lucene.search.spans.SpanScorer (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { NullPointerException } from "../../errors.js";
import { lassert } from "../../util/assertions.js";
import { Scorer } from "../Scorer.js";
import type { SimScorer } from "../similarities/Similarity.js";
import type { TwoPhaseIterator } from "../TwoPhaseIterator.js";
import { Spans } from "./Spans.js";
import type { SpanWeight } from "./SpanWeight.js";

/** Public for extension only. */
export class SpanScorer extends Scorer {
  protected readonly spans: Spans;
  protected readonly docScorer: SimScorer;

  /** accumulated sloppy freq (computed in setFreqCurrentDoc) */
  protected freq_ = 0;
  /** number of matches (computed in setFreqCurrentDoc) */
  protected numMatches = 0;

  private lastScoredDoc = -1; // last doc we called setFreqCurrentDoc() for

  /** @internal protected in Java */
  constructor(spans: Spans, weight: SpanWeight, docScorer: SimScorer) {
    super(weight);
    if (docScorer === null || docScorer === undefined) throw new NullPointerException();
    if (spans === null || spans === undefined) throw new NullPointerException();
    this.docScorer = docScorer;
    this.spans = spans;
  }

  override nextDoc(): number {
    return this.spans.nextDoc();
  }

  override advance(target: number): number {
    return this.spans.advance(target);
  }

  private ensureFreq(): void {
    const currentDoc = this.spans.docID();
    if (this.lastScoredDoc !== currentDoc) {
      this.setFreqCurrentDoc();
      this.lastScoredDoc = currentDoc;
    }
  }

  protected setFreqCurrentDoc(): void {
    this.freq_ = 0.0;
    this.numMatches = 0;

    lassert(
      () => this.spans.startPosition() === -1,
      () => "incorrect initial start position, spans=" + this.spans,
    );
    lassert(
      () => this.spans.endPosition() === -1,
      () => "incorrect initial end position, spans=" + this.spans,
    );
    let prevStartPos = -1;
    let prevEndPos = -1;

    let startPos = this.spans.nextStartPosition();
    lassert(
      () => startPos !== Spans.NO_MORE_POSITIONS,
      () => "initial startPos NO_MORE_POSITIONS, spans=" + this.spans,
    );
    do {
      lassert(() => startPos >= prevStartPos);
      const endPos = this.spans.endPosition();
      lassert(() => endPos !== Spans.NO_MORE_POSITIONS);
      // This assertion can fail for Or spans on the same term:
      // spanOr([term, term]) and spanOr([term, term, term]) ...
      lassert(
        () => startPos !== prevStartPos || endPos >= prevEndPos,
        () => "decreased endPos=" + endPos,
      );
      this.numMatches++;
      const matchLength = endPos - startPos;
      this.freq_ = Math.fround(this.freq_ + this.docScorer.computeSlopFactor(matchLength));
      prevStartPos = startPos;
      prevEndPos = endPos;
      startPos = this.spans.nextStartPosition();
    } while (startPos !== Spans.NO_MORE_POSITIONS);

    lassert(
      () => this.spans.startPosition() === Spans.NO_MORE_POSITIONS,
      () => "incorrect final start position, spans=" + this.spans,
    );
    lassert(
      () => this.spans.endPosition() === Spans.NO_MORE_POSITIONS,
      () => "incorrect final end position, spans=" + this.spans,
    );
  }

  /** Score the current doc. The default implementation scores the doc with the similarity using the slop-adjusted {@link #freq}. */
  protected scoreCurrentDoc(): number {
    return this.docScorer.score(this.spans.docID(), this.freq_);
  }

  override docID(): number {
    return this.spans.docID();
  }

  override score(): number {
    this.ensureFreq();
    return this.scoreCurrentDoc();
  }

  override freq(): number {
    this.ensureFreq();
    return this.numMatches;
  }

  /** Returns the intermediate "sloppy freq" adjusted for edit distance */
  sloppyFreq(): number {
    this.ensureFreq();
    return this.freq_;
  }

  override cost(): number {
    return this.spans.cost();
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    return this.spans.asTwoPhaseIterator();
  }
}
