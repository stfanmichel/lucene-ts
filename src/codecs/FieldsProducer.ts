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

// Port of org.apache.lucene.codecs.FieldsProducer (Lucene 5.2.1).

import { Fields } from "../index/Fields.js";
import type { Closeable } from "../io/Closeable.js";
import type { Accountable } from "../util/Accountable.js";

/**
 * Abstract API that produces terms, doc, freq, prox, offset and payloads postings.
 * @lucene.experimental
 */
export abstract class FieldsProducer extends Fields implements Closeable, Accountable {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {
    super();
  }

  abstract close(): void;

  /**
   * Checks consistency of this reader.
   * <p>Note that this may be costly in terms of I/O, e.g. may involve computing a checksum value against large data
   * files.</p>
   * @lucene.internal
   */
  abstract checkIntegrity(): void;

  /**
   * Returns an instance optimized for merging.
   * <p>The default implementation returns <code>this</code></p>
   */
  getMergeInstance(): FieldsProducer {
    return this;
  }

  abstract ramBytesUsed(): number;
  abstract getChildResources(): readonly Accountable[];
}
