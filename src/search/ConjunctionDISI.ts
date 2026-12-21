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

// Port of org.apache.lucene.search.ConjunctionDISI (Lucene 5.2.1).
// Deviation: CollectionUtil.timSort(list, cmp) is Array.prototype.sort (stable, like TimSort).

import { lassert } from "../util/assertions.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import { TwoPhaseIterator } from "./TwoPhaseIterator.js";

/**
 * A conjunction of DocIdSetIterators. Requires that all of its sub-iterators must be on the same document all the time.
 * This iterates over the doc ids that are present in each given DocIdSetIterator.
 * @lucene.internal
 */
export class ConjunctionDISI extends DocIdSetIterator {
  /** Create a conjunction over the provided iterators, taking advantage of {@link TwoPhaseIterator}. */
  static intersect(iterators: readonly DocIdSetIterator[]): ConjunctionDISI {
    lassert(() => iterators.length >= 2);

    const allIterators: DocIdSetIterator[] = [];
    const twoPhaseIterators: TwoPhaseIterator[] = [];
    for (const iter of iterators) {
      const twoPhaseIter = TwoPhaseIterator.asTwoPhaseIterator(iter);
      if (twoPhaseIter !== null) {
        allIterators.push(twoPhaseIter.approximation());
        twoPhaseIterators.push(twoPhaseIter);
      } else {
        // no approximation support, use the iterator as-is
        allIterators.push(iter);
      }
    }

    if (twoPhaseIterators.length === 0) {
      return new ConjunctionDISI(allIterators);
    } else {
      return new TwoPhase(allIterators, twoPhaseIterators);
    }
  }

  /** @internal */
  readonly lead: DocIdSetIterator;
  /** @internal */
  readonly others: DocIdSetIterator[];

  /** @internal package-private in Java (the argument list is sorted in place, as in Java) */
  constructor(iterators: DocIdSetIterator[]) {
    super();
    lassert(() => iterators.length >= 2);
    // Sort the array the first time to allow the least frequent DocsEnum to lead the matching.
    iterators.sort((o1, o2) => {
      const a = o1.cost();
      const b = o2.cost();
      return a < b ? -1 : a === b ? 0 : 1;
    });
    this.lead = iterators[0]!;
    this.others = iterators.slice(1);
  }

  protected matches(): boolean {
    return true;
  }

  /** @internal package-private in Java */
  asTwoPhaseIterator(): TwoPhaseIterator | null {
    return null;
  }

  private doNext(doc: number): number {
    for (;;) {
      if (doc === DocIdSetIterator.NO_MORE_DOCS) {
        // we need this check because it is only ok to call #matches when positioned
        return DocIdSetIterator.NO_MORE_DOCS;
      }

      advanceHead: for (;;) {
        for (const other of this.others) {
          // invariant: docsAndFreqs[i].doc <= doc at this point.

          // docsAndFreqs[i].doc may already be equal to doc if we "broke advanceHead" on the previous iteration and the advance on the lead scorer exactly matched.
          if (other.docID() < doc) {
            const next = other.advance(doc);

            if (next > doc) {
              // DocsEnum beyond the current doc - break and advance lead to the new highest doc.
              doc = this.lead.advance(next);
              break advanceHead;
            }
          }
        }

        // success - all DocsEnums are on the same doc
        if (this.matches()) {
          return doc;
        } else {
          // special case: the approximation matched but the two-phase check did not
          doc = this.lead.nextDoc();
          break advanceHead;
        }
      }
    }
  }

  advance(target: number): number {
    return this.doNext(this.lead.advance(target));
  }

  docID(): number {
    return this.lead.docID();
  }

  nextDoc(): number {
    return this.doNext(this.lead.nextDoc());
  }

  cost(): number {
    return this.lead.cost(); // overestimate
  }
}

/**
 * {@link TwoPhaseIterator} implementing a conjunction.
 */
class TwoPhaseConjunctionDISI extends TwoPhaseIterator {
  private readonly twoPhaseIterators: TwoPhaseIterator[];

  constructor(iterators: DocIdSetIterator[], twoPhaseIterators: TwoPhaseIterator[]) {
    super(new ConjunctionDISI(iterators));
    lassert(() => twoPhaseIterators.length > 0);
    this.twoPhaseIterators = [...twoPhaseIterators];
  }

  matches(): boolean {
    for (const twoPhaseIterator of this.twoPhaseIterators) {
      // Check the two-phase iterators that the conjunction relies on
      if (twoPhaseIterator.matches() === false) {
        return false;
      }
    }
    return true;
  }
}

/** A conjunction DISI built on top of approximations. This implementation verifies that documents actually match by consulting the provided {@link TwoPhaseIterator}s. */
class TwoPhase extends ConjunctionDISI {
  private readonly twoPhaseView: TwoPhaseConjunctionDISI;

  constructor(iterators: DocIdSetIterator[], twoPhaseIterators: TwoPhaseIterator[]) {
    super(iterators);
    this.twoPhaseView = new TwoPhaseConjunctionDISI(iterators, twoPhaseIterators);
  }

  override asTwoPhaseIterator(): TwoPhaseIterator | null {
    return this.twoPhaseView;
  }

  protected override matches(): boolean {
    return this.twoPhaseView.matches();
  }
}
