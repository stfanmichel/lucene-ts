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

// Port of org.apache.lucene.search.ScoreDoc (Lucene 5.2.1).

import { floatToString } from "../util/JavaNumbers.js";

/** Holds one hit in {@link TopDocs}. */
export class ScoreDoc {
  /** The score of this document for the query (float). */
  score: number;

  /** A hit document's number. */
  doc: number;

  /** Only set by {@link TopDocs#merge} */
  shardIndex: number;

  /** Constructs a ScoreDoc. */
  constructor(doc: number, score: number, shardIndex: number = -1) {
    this.doc = doc;
    this.score = Math.fround(score);
    this.shardIndex = shardIndex;
  }

  // A convenience method for debugging.
  toString(): string {
    return "doc=" + this.doc + " score=" + floatToString(this.score) + " shardIndex=" + this.shardIndex;
  }
}
