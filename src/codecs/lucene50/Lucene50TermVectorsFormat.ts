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

// Port of org.apache.lucene.codecs.lucene50.Lucene50TermVectorsFormat (Lucene 5.2.1) -- READ SIDE.

import { CompressingTermVectorsFormat } from "../compressing/CompressingTermVectorsFormat.js";
import { CompressionMode } from "../compressing/CompressionMode.js";

/**
 * Lucene 5.0 {@link TermVectorsFormat term vectors format}.
 * <p>Very similarly to {@link Lucene50StoredFieldsFormat}, this format is based on compressed chunks of data, with
 * document-level granularity so that a document can never span across distinct chunks. Moreover, data is made as compact
 * as possible: metadata is compressed using packed ints, terms and payloads are compressed using LZ4 (CompressionMode.FAST),
 * positions, offsets and flags are delta-coded. Files: <tt>.tvx</tt> (index) and <tt>.tvd</tt> (data).</p>
 * @lucene.experimental
 */
export class Lucene50TermVectorsFormat extends CompressingTermVectorsFormat {
  /** Sole constructor. */
  constructor() {
    super("Lucene50TermVectors", "", CompressionMode.FAST, 1 << 12, 1024);
  }
}
