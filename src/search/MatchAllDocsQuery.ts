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

// Port of org.apache.lucene.search.MatchAllDocsQuery (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { Bits } from "../util/Bits.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { Query } from "./Query.js";
import { RandomAccessWeight } from "./RandomAccessWeight.js";
import type { Weight } from "./Weight.js";

/** A query that matches all documents. */
export class MatchAllDocsQuery extends Query {
  override createWeight(_searcher: IndexSearcher, _needsScores: boolean): Weight {
    const query = this;
    return new (class extends RandomAccessWeight {
      constructor() {
        super(query);
      }

      protected getMatchingDocs(context: LeafReaderContext): Bits {
        return new Bits.MatchAllBits(context.reader().maxDoc());
      }

      override toString(): string {
        return "weight(" + query + ")";
      }
    })();
  }

  toStringField(_field: string): string {
    return "*:*" + ToStringUtils.boost(this.getBoost());
  }
}
