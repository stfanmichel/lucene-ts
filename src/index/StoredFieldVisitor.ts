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

// Port of org.apache.lucene.index.StoredFieldVisitor (Lucene 5.2.1).
//
// Types: a Java long is a bigint (stored long values are data), float/double are numbers, byte[] is Uint8Array.
// Status is a numeric TS enum (YES, NO, STOP).

import type { FieldInfo } from "./FieldInfo.js";

/** Needs to return a Status of YES, NO or STOP. */
export enum StoredFieldVisitorStatus {
  /** YES: the field should be visited. */
  YES,
  /** NO: don't visit this field, but continue processing fields for this document. */
  NO,
  /** STOP: don't visit this field and stop processing any other fields for this document. */
  STOP,
}

/**
 * Expert: provides a low-level means of accessing the stored field values in an index. See
 * IndexReader.document(int, StoredFieldVisitor).
 * <p><b>NOTE</b>: a StoredFieldVisitor implementation should not try to load or visit other stored documents in the
 * same reader because the implementation of stored fields for most codecs is not reeentrant and you will see strange
 * exceptions as a result.</p>
 */
export abstract class StoredFieldVisitor {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Process a binary field. */
  binaryField(_fieldInfo: FieldInfo, _value: Uint8Array): void {}

  /** Process a string field; the value is the UTF-8 encoding of the string. */
  stringField(_fieldInfo: FieldInfo, _value: Uint8Array): void {}

  /** Process a int numeric field. */
  intField(_fieldInfo: FieldInfo, _value: number): void {}

  /** Process a long numeric field. */
  longField(_fieldInfo: FieldInfo, _value: bigint): void {}

  /** Process a float numeric field. */
  floatField(_fieldInfo: FieldInfo, _value: number): void {}

  /** Process a double numeric field. */
  doubleField(_fieldInfo: FieldInfo, _value: number): void {}

  /** Hook before processing a field. Before a field is processed, this method is invoked so that subclasses can return a {@link StoredFieldVisitorStatus} representing whether they need that particular field or not, or to stop processing altogether. */
  abstract needsField(fieldInfo: FieldInfo): StoredFieldVisitorStatus;
}
