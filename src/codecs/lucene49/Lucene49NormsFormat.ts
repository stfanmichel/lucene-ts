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

// Port of org.apache.lucene.codecs.lucene49.Lucene49NormsFormat (Lucene 5.2.1 backward-codecs).
// Read side only: normsConsumer (writing) is not ported.

import { UnsupportedOperationException } from "../../errors.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { NormsFormat } from "../NormsFormat.js";
import type { NormsProducer } from "../NormsProducer.js";
import { UndeadNormsProducer } from "../UndeadNormsProducer.js";
import { Lucene49NormsProducer } from "./Lucene49NormsProducer.js";

/**
 * Lucene 4.9 Score normalization format.
 * @deprecated Only for reading old 4.9/4.10 segments
 */
export class Lucene49NormsFormat extends NormsFormat {
  static readonly DATA_CODEC = "Lucene49NormsData";
  static readonly DATA_EXTENSION = "nvd";
  static readonly METADATA_CODEC = "Lucene49NormsMetadata";
  static readonly METADATA_EXTENSION = "nvm";
  static readonly VERSION_START = 0;
  static readonly VERSION_CURRENT = Lucene49NormsFormat.VERSION_START;

  /** Sole Constructor */
  constructor() {
    super();
  }

  normsConsumer(): never {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }

  normsProducer(state: SegmentReadState): NormsProducer {
    if (UndeadNormsProducer.isUndeadArmy(state.fieldInfos)) {
      return UndeadNormsProducer.INSTANCE;
    } else {
      return new Lucene49NormsProducer(
        state,
        Lucene49NormsFormat.DATA_CODEC,
        Lucene49NormsFormat.DATA_EXTENSION,
        Lucene49NormsFormat.METADATA_CODEC,
        Lucene49NormsFormat.METADATA_EXTENSION,
      );
    }
  }
}
