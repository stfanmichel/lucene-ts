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

// Port of the constants of org.apache.lucene.codecs.lucene50.Lucene50DocValuesConsumer (Lucene 5.2.1).
// The writing side is deferred (see ROADMAP-LECTURE.md): only what the reader needs is ported here.

/** Constants shared by the Lucene50 doc values writer and reader. */
export class Lucene50DocValuesConsumer {
  private constructor() {}

  /** Compressed using packed blocks of ints. */
  static readonly DELTA_COMPRESSED = 0;
  /** Compressed by computing the GCD. */
  static readonly GCD_COMPRESSED = 1;
  /** Compressed by giving IDs to unique values. */
  static readonly TABLE_COMPRESSED = 2;
  /** Compressed with monotonically increasing values */
  static readonly MONOTONIC_COMPRESSED = 3;
  /** Compressed with constant value (uses only missing bitset) */
  static readonly CONST_COMPRESSED = 4;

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

  /** placeholder for missing offset that means there are no missing values */
  static readonly ALL_LIVE = -1;
  /** placeholder for missing offset that means all values are missing */
  static readonly ALL_MISSING = -2;

  // address terms in blocks of 16 terms
  static readonly INTERVAL_SHIFT = 4;
  static readonly INTERVAL_COUNT = 1 << Lucene50DocValuesConsumer.INTERVAL_SHIFT;
  static readonly INTERVAL_MASK = Lucene50DocValuesConsumer.INTERVAL_COUNT - 1;

  // build reverse index from every 1024th term
  static readonly REVERSE_INTERVAL_SHIFT = 10;
  static readonly REVERSE_INTERVAL_COUNT = 1 << Lucene50DocValuesConsumer.REVERSE_INTERVAL_SHIFT;
  static readonly REVERSE_INTERVAL_MASK = Lucene50DocValuesConsumer.REVERSE_INTERVAL_COUNT - 1;

  // for conversion from reverse index to block
  static readonly BLOCK_INTERVAL_SHIFT = Lucene50DocValuesConsumer.REVERSE_INTERVAL_SHIFT - Lucene50DocValuesConsumer.INTERVAL_SHIFT;
  static readonly BLOCK_INTERVAL_COUNT = 1 << Lucene50DocValuesConsumer.BLOCK_INTERVAL_SHIFT;
  static readonly BLOCK_INTERVAL_MASK = Lucene50DocValuesConsumer.BLOCK_INTERVAL_COUNT - 1;
}
