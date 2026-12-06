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

// Port of org.apache.lucene.codecs.lucene50.Lucene50NormsFormat (Lucene 5.2.1) -- READ SIDE.
// Deviation: normsConsumer (the write path) is not ported and throws UnsupportedOperationException.

import { UnsupportedOperationException } from "../../errors.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { NormsFormat } from "../NormsFormat.js";
import type { NormsProducer } from "../NormsProducer.js";
import { Lucene50NormsProducer } from "./Lucene50NormsProducer.js";

/**
 * Lucene 5.0 Norms format. Norms are encoded per field in one of seven encodings (constant, uncompressed byte[],
 * table, delta, indirect, patched bitset, patched table); see the Java documentation for the .nvd / .nvm layout.
 * @lucene.experimental
 */
export class Lucene50NormsFormat extends NormsFormat {
  /** @internal package-private in Java */
  static readonly DATA_CODEC = "Lucene50NormsData";
  /** @internal */
  static readonly DATA_EXTENSION = "nvd";
  /** @internal */
  static readonly METADATA_CODEC = "Lucene50NormsMetadata";
  /** @internal */
  static readonly METADATA_EXTENSION = "nvm";
  /** @internal */
  static readonly VERSION_START = 0;
  /** @internal */
  static readonly VERSION_CURRENT = Lucene50NormsFormat.VERSION_START;

  /** Sole Constructor */
  constructor() {
    super();
  }

  normsProducer(state: SegmentReadState): NormsProducer {
    return new Lucene50NormsProducer(state, Lucene50NormsFormat.DATA_CODEC, Lucene50NormsFormat.DATA_EXTENSION, Lucene50NormsFormat.METADATA_CODEC, Lucene50NormsFormat.METADATA_EXTENSION);
  }

  /** Not ported (index writing). */
  normsConsumer(_state: unknown): never {
    throw new UnsupportedOperationException("normsConsumer: index writing is not ported");
  }
}
