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
// Port of org.apache.lucene.search.TermCollectingRewrite (Lucene 5.2.1).

import type { IndexReader } from "../index/IndexReader.js";
import type { IndexReaderContext } from "../index/IndexReaderContext.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Term } from "../index/Term.js";
import type { TermContext } from "../index/TermContext.js";
import { TermsEnum } from "../index/TermsEnum.js";
import { lassert } from "../util/assertions.js";
import { AttributeSource } from "../util/AttributeSource.js";
import type { BytesRef } from "../util/BytesRef.js";
import type { MultiTermQuery } from "./MultiTermQuery.js";
import type { Query } from "./Query.js";
import { RewriteMethod } from "./RewriteMethod.js";

/** @internal */
export abstract class TermCollectingRewrite<Q extends Query> extends RewriteMethod {
  /** Return a suitable top-level Query for holding all expanded terms. */
  protected abstract getTopLevelQuery(): Q;

  /** Add a MultiTermQuery term to the top-level query */
  protected abstract addClause(topLevel: Q, term: Term, docCount: number, boost: number, states: TermContext | null): void;

  /** @internal */
  collectTerms(reader: IndexReader, query: MultiTermQuery, collector: TermCollector): void {
    const topReaderContext: IndexReaderContext = reader.getContext();
    for (const context of topReaderContext.leaves()) {
      const terms = context.reader().terms(query.getField());
      if (terms === null) {
        // field does not exist
        continue;
      }

      const termsEnum = this.getTermsEnum(query, terms, collector.attributes);
      lassert(() => termsEnum !== null);

      if (termsEnum === TermsEnum.EMPTY) continue;

      // Check comparator compatibility:
      collector.setReaderContext(topReaderContext, context);
      collector.setNextEnum(termsEnum);
      let bytes: BytesRef | null;
      while ((bytes = termsEnum.next()) !== null) {
        if (!collector.collect(bytes)) return; // interrupt whole term collection, so also don't iterate other subReaders
      }
    }
  }

}

/** @internal */
export abstract class TermCollector {
  protected readerContext!: LeafReaderContext;
  protected topReaderContext!: IndexReaderContext;

  setReaderContext(topReaderContext: IndexReaderContext, readerContext: LeafReaderContext): void {
    this.readerContext = readerContext;
    this.topReaderContext = topReaderContext;
  }

  /** attributes used for communication with the enum */
  readonly attributes = new AttributeSource();

  /** return false to stop collecting */
  abstract collect(bytes: BytesRef): boolean;

  /** the next segment's {@link TermsEnum} that is used to collect terms */
  abstract setNextEnum(termsEnum: TermsEnum): void;
}
