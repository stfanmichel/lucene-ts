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

// Port of org.apache.lucene.search.spans.ConjunctionSpans (Lucene 5.2.1).

import { IllegalArgumentException } from "../../errors.js";
import { ConjunctionDISI } from "../ConjunctionDISI.js";
import type { DocIdSetIterator } from "../DocIdSetIterator.js";
import { TwoPhaseIterator } from "../TwoPhaseIterator.js";
import { Spans } from "./Spans.js";

/** Common super class for multiple sub spans required in a document. */
export abstract class ConjunctionSpans extends Spans {
  /** @internal in query order */
  readonly subSpans: Spans[];
  /** @internal use to move to next doc with all clauses */
  readonly conjunction: DocIdSetIterator;
  /** @internal a first start position is available in current doc for nextStartPosition */
  atFirstInCurrentDoc: boolean;
  /** @internal one subspans exhausted in current doc */
  oneExhaustedInCurrentDoc = false;

  /** @internal */
  constructor(subSpans: readonly Spans[]) {
    super();
    if (subSpans.length < 2) {
      throw new IllegalArgumentException("Less than 2 subSpans.size():" + subSpans.length);
    }
    this.subSpans = [...subSpans];
    this.conjunction = ConjunctionDISI.intersect(subSpans);
    this.atFirstInCurrentDoc = true; // ensure for doc -1 that start/end positions are -1
  }

  docID(): number {
    return this.conjunction.docID();
  }

  cost(): number {
    return this.conjunction.cost();
  }

  nextDoc(): number {
    return this.conjunction.nextDoc() === Spans.NO_MORE_DOCS ? Spans.NO_MORE_DOCS : this.toMatchDoc();
  }

  advance(target: number): number {
    return this.conjunction.advance(target) === Spans.NO_MORE_DOCS ? Spans.NO_MORE_DOCS : this.toMatchDoc();
  }

  /** @internal */
  toMatchDoc(): number {
    this.oneExhaustedInCurrentDoc = false;
    for (;;) {
      if (this.twoPhaseCurrentDocMatches()) {
        return this.docID();
      }
      if (this.conjunction.nextDoc() === Spans.NO_MORE_DOCS) {
        return Spans.NO_MORE_DOCS;
      }
    }
  }

  /** @internal */
  abstract twoPhaseCurrentDocMatches(): boolean;

  /** Return a {@link TwoPhaseIterator} view of this ConjunctionSpans. */
  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    const self = this;
    return new (class extends TwoPhaseIterator {
      constructor() {
        super(self.conjunction);
      }
      matches(): boolean {
        return self.twoPhaseCurrentDocMatches();
      }
    })();
  }

  getSubSpans(): Spans[] {
    return this.subSpans;
  }
}
