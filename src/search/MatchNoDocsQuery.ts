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

// Port of org.apache.lucene.search.MatchNoDocsQuery (Lucene 5.2.1).

import type { IndexReader } from "../index/IndexReader.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { BooleanQuery } from "./BooleanQuery.js";
import { Query } from "./Query.js";

/** A query that matches no documents. */
export class MatchNoDocsQuery extends Query {
  override rewrite(_reader: IndexReader): Query {
    // Rewrite to an empty BooleanQuery so no Scorer or Weight is required
    return new BooleanQuery();
  }

  toStringField(_field: string): string {
    let buffer = "";
    buffer += "_none_";
    buffer += ToStringUtils.boost(this.getBoost());
    return buffer;
  }
}
