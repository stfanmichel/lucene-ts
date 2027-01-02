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

// Port of org.apache.lucene.search.TwoPhaseDocIdSetIterator (Lucene 5.2.1).
// Deviation: the Java abstract class has a single static helper; the anonymous DocIdSetIterator is a closure class.

import { DocIdSetIterator } from "./DocIdSetIterator.js";

/** An approximation of a {@link DocIdSetIterator}. Superseded by TwoPhaseIterator, kept for API parity. */
export abstract class TwoPhaseDocIdSetIterator {
  /** Return a {@link DocIdSetIterator} view of the provided {@link TwoPhaseDocIdSetIterator}. */
  static asDocIdSetIterator(twoPhaseIterator: TwoPhaseDocIdSetIterator): DocIdSetIterator {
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

  /** Return an approximation. */
  abstract approximation(): DocIdSetIterator;

  /** Return whether the current doc ID that the iterator is on matches. */
  abstract matches(): boolean;
}
