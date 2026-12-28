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

// Port of org.apache.lucene.search.DocValuesDocIdSet (Lucene 5.2.1).

import { BitDocIdSet } from "../util/BitDocIdSet.js";
import type { Bits } from "../util/Bits.js";
import { FixedBitSet } from "../util/FixedBitSet.js";
import { DocIdSet } from "./DocIdSet.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import { FilteredDocIdSetIterator } from "./FilteredDocIdSetIterator.js";

/** Base class for DocIdSet to be used with DocValues. The implementation of its iterator is very stupid and slow if the implementation of the {@link #matchDoc} method is not optimized, as iterators simply increment the document id until {@code matchDoc(int)} returns true. */
export abstract class DocValuesDocIdSet extends DocIdSet {
  protected readonly maxDoc: number;
  protected readonly acceptDocs: Bits | null;

  constructor(maxDoc: number, acceptDocs: Bits | null) {
    super();
    this.maxDoc = maxDoc;
    this.acceptDocs = acceptDocs;
  }

  /** this method checks, if a doc is a hit */
  protected abstract matchDoc(doc: number): boolean;

  ramBytesUsed(): number {
    return 0;
  }

  override bits(): Bits | null {
    const self = this;
    const acceptDocs = this.acceptDocs;
    return acceptDocs === null
      ? {
          get(docid: number): boolean {
            return self.matchDoc(docid);
          },
          length(): number {
            return self.maxDoc;
          },
        }
      : {
          get(docid: number): boolean {
            return acceptDocs.get(docid) && self.matchDoc(docid);
          },
          length(): number {
            return self.maxDoc;
          },
        };
  }

  iterator(): DocIdSetIterator {
    const self = this;
    const acceptDocs = this.acceptDocs;
    const maxDoc = this.maxDoc;
    if (acceptDocs === null) {
      // Specialization optimization disregard acceptDocs
      return new (class extends DocIdSetIterator {
        private doc = -1;

        docID(): number {
          return this.doc;
        }

        nextDoc(): number {
          do {
            this.doc++;
            if (this.doc >= maxDoc) {
              return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
            }
          } while (!self.matchDoc(this.doc));
          return this.doc;
        }

        advance(target: number): number {
          for (this.doc = target; this.doc < maxDoc; this.doc++) {
            if (self.matchDoc(this.doc)) {
              return this.doc;
            }
          }
          return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
        }

        cost(): number {
          return maxDoc;
        }
      })();
    } else if (acceptDocs instanceof FixedBitSet) {
      // special case for FixedBitSet: use the iterator and filter it (used e.g. when Filters are chained by FilteredQuery)
      return new (class extends FilteredDocIdSetIterator {
        protected match(doc: number): boolean {
          return self.matchDoc(doc);
        }
      })(new BitDocIdSet(acceptDocs).iterator());
    } else {
      // Stupid slow default fallback, but we don't care: We only use it for the (rarely used) case of Filters on non-FixedBitSet acceptDocs
      return new (class extends DocIdSetIterator {
        private doc = -1;

        docID(): number {
          return this.doc;
        }

        nextDoc(): number {
          return this.advance(this.doc + 1);
        }

        advance(target: number): number {
          for (this.doc = target; this.doc < maxDoc; this.doc++) {
            if (acceptDocs.get(this.doc) && self.matchDoc(this.doc)) {
              return this.doc;
            }
          }
          return (this.doc = DocIdSetIterator.NO_MORE_DOCS);
        }

        cost(): number {
          return maxDoc;
        }
      })();
    }
  }
}
