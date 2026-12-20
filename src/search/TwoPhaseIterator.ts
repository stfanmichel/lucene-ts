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

// Port of org.apache.lucene.search.TwoPhaseIterator (Lucene 5.2.1).
// Deviation: the Spans branch of asTwoPhaseIterator(DocIdSetIterator) is added with the span queries (not ported yet).

import { NullPointerException } from "../errors.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import { Scorer } from "./Scorer.js";

/**
 * Returned by {@link Scorer#asTwoPhaseIterator()} to expose an approximation of a {@link DocIdSetIterator}.
 * When the {@link #approximation()}'s {@link DocIdSetIterator#nextDoc()} or {@link DocIdSetIterator#advance(int)}
 * return, {@link #matches()} needs to be checked in order to know whether the returned doc ID actually matches.
 */
export abstract class TwoPhaseIterator {
  protected readonly approximation_: DocIdSetIterator;

  protected constructor(approximation: DocIdSetIterator) {
    if (approximation === null || approximation === undefined) throw new NullPointerException();
    this.approximation_ = approximation;
  }

  /** Return a {@link DocIdSetIterator} view of the provided {@link TwoPhaseIterator}. */
  static asDocIdSetIterator(twoPhaseIterator: TwoPhaseIterator): DocIdSetIterator {
    const approximation = twoPhaseIterator.approximation();
    return new (class extends DocIdSetIterator {
      docID(): number {
        return approximation.docID();
      }

      nextDoc(): number {
        return this.doNext(approximation.nextDoc());
      }

      advance(target: number): number {
        return this.doNext(approximation.advance(target));
      }

      private doNext(doc: number): number {
        for (; ; doc = approximation.nextDoc()) {
          if (doc === DocIdSetIterator.NO_MORE_DOCS) {
            return DocIdSetIterator.NO_MORE_DOCS;
          } else if (twoPhaseIterator.matches()) {
            return doc;
          }
        }
      }

      cost(): number {
        return approximation.cost();
      }
    })();
  }

  /** Return an approximation. The returned {@link DocIdSetIterator} is a superset of the matching documents. */
  approximation(): DocIdSetIterator {
    return this.approximation_;
  }

  /** Return whether the current doc ID that the iterator is on matches. */
  abstract matches(): boolean;

  /** If the given {@link DocIdSetIterator} has a {@link TwoPhaseIterator} view, return it, else return <code>null</code>. */
  static asTwoPhaseIterator(iter: DocIdSetIterator): TwoPhaseIterator | null {
    return iter instanceof Scorer ? iter.asTwoPhaseIterator() : null;
  }
}
