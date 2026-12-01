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

// Port of org.apache.lucene.index.Fields (Lucene 5.2.1).
// Deviation: java.util.Iterator<String> is a JS Iterable/Iterator of strings.

import type { Terms } from "./Terms.js";

/**
 * Flex API for access to fields and terms
 * @lucene.experimental
 */
export abstract class Fields implements Iterable<string> {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Returns an iterator that will step through all fields names. This will not return null. */
  abstract [Symbol.iterator](): Iterator<string>;

  /** Get the {@link Terms} for this field. This will return null if the field does not exist. */
  abstract terms(field: string): Terms | null;

  /** Returns the number of fields or -1 if the number of distinct field names is unknown. */
  abstract size(): number;

  /** Zero-length {@code Fields} array. */
  static readonly EMPTY_ARRAY: Fields[] = [];
}
