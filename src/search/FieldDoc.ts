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
// Port of org.apache.lucene.search.FieldDoc (Lucene 5.2.1).
// Deviation: the Java Object[] fields hold JS values: number (int/float/double), bigint (long), BytesRef (strings).

import { ScoreDoc } from "./ScoreDoc.js";

/** Expert: A ScoreDoc which also contains information about how to sort the referenced document. */
export class FieldDoc extends ScoreDoc {
  /** Expert: The values which are used to sort the referenced document. */
  fields: unknown[] | null = null;

  /** Expert: Creates one of these objects with empty sort information. */
  constructor(doc: number, score: number);
  /** Expert: Creates one of these objects with the given sort information. */
  constructor(doc: number, score: number, fields: unknown[] | null);
  /** Expert: Creates one of these objects with the given sort information. */
  constructor(doc: number, score: number, fields: unknown[] | null, shardIndex: number);
  constructor(doc: number, score: number, fields?: unknown[] | null, shardIndex?: number) {
    super(doc, score, shardIndex);
    this.fields = fields ?? null;
  }

  override toString(): string {
    // super.toString returns the doc and score information, so just add the fields information
    return super.toString() + " fields=" + (this.fields === null ? "null" : "[" + this.fields.map((f) => String(f)).join(", ") + "]");
  }
}
