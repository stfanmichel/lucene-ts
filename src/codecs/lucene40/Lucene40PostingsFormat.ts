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

// Port of org.apache.lucene.codecs.lucene40.Lucene40PostingsFormat (Lucene 5.2.1 backward-codecs); read-only.

import { UnsupportedOperationException } from "../../errors.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { Lucene40BlockTreeTermsReader } from "../blocktree/Lucene40BlockTreeTermsReader.js";
import type { FieldsProducer } from "../FieldsProducer.js";
import { PostingsFormat } from "../PostingsFormat.js";
import type { PostingsReaderBase } from "../PostingsReaderBase.js";
import { Lucene40PostingsReader } from "./Lucene40PostingsReader.js";

/**
 * Lucene 4.0 Postings format.
 * @deprecated Only for reading old 4.0 segments
 */
export class Lucene40PostingsFormat extends PostingsFormat {
  /** Extension of freq postings file */
  static readonly FREQ_EXTENSION = "frq";

  /** Extension of prox postings file */
  static readonly PROX_EXTENSION = "prx";

  /** Sole constructor. */
  constructor() {
    super("Lucene40");
  }

  fieldsConsumer(_state: unknown): never {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }

  fieldsProducer(state: SegmentReadState): FieldsProducer {
    const postings: PostingsReaderBase = new Lucene40PostingsReader(state.directory, state.fieldInfos, state.segmentInfo, state.context, state.segmentSuffix);

    let success = false;
    try {
      const ret: FieldsProducer = new Lucene40BlockTreeTermsReader(postings, state);
      success = true;
      return ret;
    } finally {
      if (!success) {
        postings.close();
      }
    }
  }

  override toString(): string {
    return this.getName();
  }
}
