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

// Port of org.apache.lucene.search.DocValuesRewriteMethod (Lucene 5.2.1).
// Deviations: the package-private MultiTermQueryDocValuesWrapper is exported (@internal); `query.field` is read through getField().

import { DocValues } from "../index/DocValues.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { SortedSetDocValues } from "../index/SortedSetDocValues.js";
import { Terms } from "../index/Terms.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import { AttributeSource } from "../util/AttributeSource.js";
import { lassert } from "../util/assertions.js";
import type { Bits } from "../util/Bits.js";
import { Float, javaStringHashCode } from "../util/JavaNumbers.js";
import { LongBitSet } from "../util/LongBitSet.js";
import { ConstantScoreQuery } from "./ConstantScoreQuery.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import type { MultiTermQuery } from "./MultiTermQuery.js";
import { Query } from "./Query.js";
import { RandomAccessWeight } from "./RandomAccessWeight.js";
import { RewriteMethod } from "./RewriteMethod.js";
import type { Weight } from "./Weight.js";

/** Rewrites MultiTermQueries into a filter, using DocValues for term enumeration. */
export class DocValuesRewriteMethod extends RewriteMethod {
  rewrite(_reader: IndexReader, query: MultiTermQuery): Query {
    const result = new ConstantScoreQuery(new MultiTermQueryDocValuesWrapper(query));
    result.setBoost(query.getBoost());
    return result;
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    return obj instanceof DocValuesRewriteMethod;
  }

  override hashCode(): number {
    return 641;
  }
}

/** @internal */
export class MultiTermQueryDocValuesWrapper extends Query {
  protected readonly query: MultiTermQuery;

  constructor(query: MultiTermQuery) {
    super();
    this.query = query;
  }

  toStringField(field: string): string {
    return this.query.toString(field);
  }

  override equals(o: unknown): boolean {
    if (o === this) return true;
    if (o === null || o === undefined) return false;
    if (this.constructor === (o as object).constructor) {
      const that = o as MultiTermQueryDocValuesWrapper;
      return this.query.equals(that.query) && this.getBoost() === that.getBoost();
    }
    return false;
  }

  override hashCode(): number {
    // Objects.hash(getClass(), query, getBoost())
    let h = 1;
    h = (Math.imul(31, h) + javaStringHashCode(this.constructor.name)) | 0;
    h = (Math.imul(31, h) + this.query.hashCode()) | 0;
    h = (Math.imul(31, h) + Float.floatToIntBits(this.getBoost())) | 0;
    return h;
  }

  /** Returns the field name for this query */
  getField(): string {
    return this.query.getField();
  }

  override createWeight(_searcher: IndexSearcher, _needsScores: boolean): Weight {
    const query = this.query;
    return new (class extends RandomAccessWeight {
      constructor(q: Query) {
        super(q);
      }

      protected getMatchingDocs(context: LeafReaderContext): Bits | null {
        const fcsi = DocValues.getSortedSet(context.reader(), query.getField());
        const termsEnum: TermsEnum = query.getTermsEnum(
          new (class extends Terms {
            constructor() {
              super();
            }
            iterator(): TermsEnum {
              return fcsi.termsEnum();
            }
            getSumTotalTermFreq(): number {
              return -1;
            }
            getSumDocFreq(): number {
              return -1;
            }
            getDocCount(): number {
              return -1;
            }
            size(): number {
              return -1;
            }
            hasFreqs(): boolean {
              return false;
            }
            hasOffsets(): boolean {
              return false;
            }
            hasPositions(): boolean {
              return false;
            }
            hasPayloads(): boolean {
              return false;
            }
          })(),
          new AttributeSource(),
        );
        lassert(
          () => termsEnum !== null,
          () => "termsEnum is null",
        );
        if (termsEnum.next() === null) {
          // no matching terms
          return null;
        }
        // fill into a bitset
        const termSet = new LongBitSet(fcsi.getValueCount());
        do {
          const ord = termsEnum.ord();
          if (ord >= 0) {
            termSet.set(ord);
          }
        } while (termsEnum.next() !== null);

        return {
          get(doc: number): boolean {
            fcsi.setDocument(doc);
            for (let ord = fcsi.nextOrd(); ord !== SortedSetDocValues.NO_MORE_ORDS; ord = fcsi.nextOrd()) {
              if (termSet.get(ord)) {
                return true;
              }
            }
            return false;
          },
          length(): number {
            return context.reader().maxDoc();
          },
        };
      }
    })(this);
  }
}
