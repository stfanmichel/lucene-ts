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

// Port of org.apache.lucene.search.spans.FilterSpans (Lucene 5.2.1).

import { NullPointerException } from "../../errors.js";
import { lassert } from "../../util/assertions.js";
import { TwoPhaseIterator } from "../TwoPhaseIterator.js";
import { Spans } from "./Spans.js";

/** Return value for {@link FilterSpans#accept(Spans)}. */
export enum AcceptStatus {
  /** Indicates the match should be accepted */
  YES,
  /** Indicates the match should be rejected */
  NO,
  /** Indicates the match should be rejected, and the enumeration may continue with the next document. */
  NO_MORE_IN_CURRENT_DOC,
}

/** A {@link Spans} implementation wrapping another spans instance, allowing to filter spans matches easily by implementing {@link #accept}. */
export abstract class FilterSpans extends Spans {
  static readonly AcceptStatus = AcceptStatus;

  /** The wrapped spans instance. */
  protected readonly in_: Spans;

  private atFirstInCurrentDoc = false;
  private startPos = -1;

  /** Wrap the given {@link Spans}. */
  protected constructor(in_: Spans) {
    super();
    if (in_ === null || in_ === undefined) throw new NullPointerException();
    this.in_ = in_;
  }

  /** Returns YES if the candidate should be an accepted match, NO if it should not, and NO_MORE_IN_CURRENT_DOC if iteration should move on to the next document. */
  protected abstract accept(candidate: Spans): AcceptStatus;

  nextDoc(): number {
    for (;;) {
      const doc = this.in_.nextDoc();
      if (doc === Spans.NO_MORE_DOCS) {
        return Spans.NO_MORE_DOCS;
      } else if (this.twoPhaseCurrentDocMatches()) {
        return doc;
      }
    }
  }

  advance(target: number): number {
    let doc = this.in_.advance(target);
    while (doc !== Spans.NO_MORE_DOCS) {
      if (this.twoPhaseCurrentDocMatches()) {
        break;
      }
      doc = this.in_.nextDoc();
    }

    return doc;
  }

  docID(): number {
    return this.in_.docID();
  }

  nextStartPosition(): number {
    if (this.atFirstInCurrentDoc) {
      this.atFirstInCurrentDoc = false;
      return this.startPos;
    }

    for (;;) {
      this.startPos = this.in_.nextStartPosition();
      if (this.startPos === Spans.NO_MORE_POSITIONS) {
        return Spans.NO_MORE_POSITIONS;
      }
      switch (this.accept(this.in_)) {
        case AcceptStatus.YES:
          return this.startPos;
        case AcceptStatus.NO:
          break;
        case AcceptStatus.NO_MORE_IN_CURRENT_DOC:
          return (this.startPos = Spans.NO_MORE_POSITIONS); // startPos ahead for the current doc.
      }
    }
  }

  startPosition(): number {
    return this.atFirstInCurrentDoc ? -1 : this.startPos;
  }

  endPosition(): number {
    return this.atFirstInCurrentDoc ? -1 : this.startPos !== Spans.NO_MORE_POSITIONS ? this.in_.endPosition() : Spans.NO_MORE_POSITIONS;
  }

  getPayload(): Array<Uint8Array | null> | null {
    return this.in_.getPayload();
  }

  isPayloadAvailable(): boolean {
    return this.in_.isPayloadAvailable();
  }

  cost(): number {
    return this.in_.cost();
  }

  override toString(): string {
    return "Filter(" + this.in_.toString() + ")";
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    const self = this;
    const inner = this.in_.asTwoPhaseIterator();
    if (inner !== null) {
      const inner2 = inner;
      // wrapped instance has an approximation
      return new (class extends TwoPhaseIterator {
        constructor() {
          super(inner2.approximation());
        }
        matches(): boolean {
          return inner2.matches() && self.twoPhaseCurrentDocMatches();
        }
      })();
    } else {
      // wrapped instance has no approximation, but
      // we can still defer matching until absolutely needed.
      return new (class extends TwoPhaseIterator {
        constructor() {
          super(self.in_);
        }
        matches(): boolean {
          return self.twoPhaseCurrentDocMatches();
        }
      })();
    }
  }

  private atFirst(): void {
    this.atFirstInCurrentDoc = true;
  }

  /** @internal private in Java (called from the anonymous TwoPhaseIterator closures) */
  twoPhaseCurrentDocMatches(): boolean {
    this.atFirstInCurrentDoc = false;
    this.startPos = this.in_.nextStartPosition();
    lassert(() => this.startPos !== Spans.NO_MORE_POSITIONS);
    for (;;) {
      switch (this.accept(this.in_)) {
        case AcceptStatus.YES:
          this.atFirst();
          return true;
        case AcceptStatus.NO:
          this.startPos = this.in_.nextStartPosition();
          if (this.startPos !== Spans.NO_MORE_POSITIONS) {
            break;
          }
        // else fallthrough
        case AcceptStatus.NO_MORE_IN_CURRENT_DOC:
          this.startPos = -1;
          return false;
      }
    }
  }
}
