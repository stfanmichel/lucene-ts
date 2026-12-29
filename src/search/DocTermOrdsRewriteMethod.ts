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

// Port of org.apache.lucene.search.DocTermOrdsRewriteMethod (Lucene 5.2.1).

import type { IndexReader } from "../index/IndexReader.js";
import { DocValuesRewriteMethod } from "./DocValuesRewriteMethod.js";
import type { MultiTermQuery } from "./MultiTermQuery.js";
import type { Query } from "./Query.js";
import { RewriteMethod } from "./RewriteMethod.js";

/** Rewrites MultiTermQueries into a filter, using DocTermOrds for term enumeration. */
export class DocTermOrdsRewriteMethod extends RewriteMethod {
  private readonly rewriteMethod = new DocValuesRewriteMethod();

  rewrite(reader: IndexReader, query: MultiTermQuery): Query {
    return this.rewriteMethod.rewrite(reader, query);
  }

  override equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj === null || obj === undefined) return false;
    return (obj as object).constructor === this.constructor;
  }

  override hashCode(): number {
    return 877;
  }
}
