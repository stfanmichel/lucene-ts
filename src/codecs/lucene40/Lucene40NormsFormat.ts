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

// Port of org.apache.lucene.codecs.lucene40.Lucene40NormsFormat (Lucene 5.2.1 backward-codecs).
// Read side only: normsConsumer (writing) is not ported.

import { UnsupportedOperationException } from "../../errors.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { NormsFormat } from "../NormsFormat.js";
import type { NormsProducer } from "../NormsProducer.js";
import { UndeadNormsProducer } from "../UndeadNormsProducer.js";
import { Lucene40CompoundFormat } from "./Lucene40CompoundFormat.js";
import { Lucene40NormsReader } from "./Lucene40NormsReader.js";

/**
 * Lucene 4.0 Norms Format.
 * @deprecated Only for reading old 4.0 and 4.1 segments
 */
export class Lucene40NormsFormat extends NormsFormat {
  /** Sole constructor. */
  constructor() {
    super();
  }

  normsConsumer(): never {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }

  normsProducer(state: SegmentReadState): NormsProducer {
    const filename = IndexFileNames.segmentFileName(state.segmentInfo.name, "nrm", Lucene40CompoundFormat.COMPOUND_FILE_EXTENSION)!;
    if (UndeadNormsProducer.isUndeadArmy(state.fieldInfos)) {
      return UndeadNormsProducer.INSTANCE;
    } else {
      return new Lucene40NormsReader(state, filename);
    }
  }
}
