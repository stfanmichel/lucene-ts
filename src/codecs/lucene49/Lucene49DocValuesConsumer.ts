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

// Port of the constants of org.apache.lucene.codecs.lucene49.Lucene49DocValuesConsumer (Lucene 5.2.1 backward-codecs).
// The writing side is deferred (see ROADMAP-LECTURE.md): only what the reader needs is ported here.

/** Constants shared by the Lucene49 doc values writer and reader. */
export class Lucene49DocValuesConsumer {
  private constructor() {}

  static readonly BLOCK_SIZE = 16384;
  static readonly ADDRESS_INTERVAL = 16;

  /** Compressed using packed blocks of ints. */
  static readonly DELTA_COMPRESSED = 0;
  /** Compressed by computing the GCD. */
  static readonly GCD_COMPRESSED = 1;
  /** Compressed by giving IDs to unique values. */
  static readonly TABLE_COMPRESSED = 2;
  /** Compressed with monotonically increasing values */
  static readonly MONOTONIC_COMPRESSED = 3;

  /** Uncompressed binary, written directly (fixed length). */
  static readonly BINARY_FIXED_UNCOMPRESSED = 0;
  /** Uncompressed binary, written directly (variable length). */
  static readonly BINARY_VARIABLE_UNCOMPRESSED = 1;
  /** Compressed binary with shared prefixes */
  static readonly BINARY_PREFIX_COMPRESSED = 2;

  /** Standard storage for sorted set values with 1 level of indirection: {@code docId -> address -> ord}. */
  static readonly SORTED_WITH_ADDRESSES = 0;
  /** Single-valued sorted set values, encoded as sorted values, so no level of indirection: {@code docId -> ord}. */
  static readonly SORTED_SINGLE_VALUED = 1;
}
