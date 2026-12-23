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
// Port of org.apache.lucene.search.MultiTermQuery.RewriteMethod (Lucene 5.2.1).
// Deviation: lives in its own file (MultiTermQuery.RewriteMethod is a static alias) to avoid a circular import with the rewrite implementations.

import type { IndexReader } from "../index/IndexReader.js";
import type { Terms } from "../index/Terms.js";
import type { TermsEnum } from "../index/TermsEnum.js";
import type { AttributeSource } from "../util/AttributeSource.js";
import type { MultiTermQuery } from "./MultiTermQuery.js";
import type { Query } from "./Query.js";

let nextIdentityHash = 0x1b2c3d;

/** Abstract class that defines how the query is rewritten. */
export abstract class RewriteMethod {
  private readonly identityHash = (nextIdentityHash = (Math.imul(nextIdentityHash, 1103515245) + 12345) & 0x7fffffff);

  abstract rewrite(reader: IndexReader, query: MultiTermQuery): Query;

  /** Returns the {@link MultiTermQuery}s {@link TermsEnum} */
  protected getTermsEnum(query: MultiTermQuery, terms: Terms, atts: AttributeSource): TermsEnum {
    return query.getTermsEnum(terms, atts); // allow RewriteMethod subclasses to pull a TermsEnum from the MTQ
  }

  hashCode(): number {
    return this.identityHash;
  }

  equals(obj: unknown): boolean {
    return this === obj;
  }
}
