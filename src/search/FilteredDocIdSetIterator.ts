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

// Port of org.apache.lucene.search.FilteredDocIdSetIterator (Lucene 5.2.1).

import { IllegalArgumentException } from "../errors.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";

/** Abstract decorator class of a DocIdSetIterator implementation that provides on-demand filter/validation mechanism on an underlying DocIdSetIterator. See {@link FilteredDocIdSet}. */
export abstract class FilteredDocIdSetIterator extends DocIdSetIterator {
  protected _innerIter: DocIdSetIterator;
  private doc: number;

  /** Constructor. */
  constructor(innerIter: DocIdSetIterator) {
    super();
    if (innerIter === null || innerIter === undefined) {
      throw new IllegalArgumentException("null iterator");
    }
    this._innerIter = innerIter;
    this.doc = -1;
  }

  /** Returns the wrapped {@link DocIdSetIterator}. */
  getDelegate(): DocIdSetIterator {
    return this._innerIter;
  }

  /** Validation method to determine whether a docid should be in the result set. */
  protected abstract match(doc: number): boolean;

  docID(): number {
    return this.doc;
  }

  nextDoc(): number {
    while ((this.doc = this._innerIter.nextDoc()) !== DocIdSetIterator.NO_MORE_DOCS) {
      if (this.match(this.doc)) {
        return this.doc;
      }
    }
    return this.doc;
  }

  advance(target: number): number {
    this.doc = this._innerIter.advance(target);
    if (this.doc !== DocIdSetIterator.NO_MORE_DOCS) {
      if (this.match(this.doc)) {
        return this.doc;
      } else {
        while ((this.doc = this._innerIter.nextDoc()) !== DocIdSetIterator.NO_MORE_DOCS) {
          if (this.match(this.doc)) {
            return this.doc;
          }
        }
        return this.doc;
      }
    }
    return this.doc;
  }

  cost(): number {
    return this._innerIter.cost();
  }
}
