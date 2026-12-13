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

// Port of org.apache.lucene.codecs.lucene41.Lucene41PostingsFormat (Lucene 5.2.1 backward-codecs); read-only.

import { UnsupportedOperationException } from "../../errors.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { IOUtils } from "../../util/IOUtils.js";
import { Lucene40BlockTreeTermsReader } from "../blocktree/Lucene40BlockTreeTermsReader.js";
import type { FieldsProducer } from "../FieldsProducer.js";
import { PostingsFormat } from "../PostingsFormat.js";
import type { PostingsReaderBase } from "../PostingsReaderBase.js";
import { Lucene41PostingsReader } from "./Lucene41PostingsReader.js";

/**
 * Lucene 4.1 postings format.
 * @deprecated only for reading old 4.x segments
 */
export class Lucene41PostingsFormat extends PostingsFormat {
  /** Filename extension for document number, frequencies, and skip data. */
  static readonly DOC_EXTENSION = "doc";
  /** Filename extension for positions. */
  static readonly POS_EXTENSION = "pos";
  /** Filename extension for payloads and offsets. */
  static readonly PAY_EXTENSION = "pay";

  /** @internal */ static readonly maxSkipLevels = 10;

  /** @internal */ static readonly TERMS_CODEC = "Lucene41PostingsWriterTerms";
  /** @internal */ static readonly DOC_CODEC = "Lucene41PostingsWriterDoc";
  /** @internal */ static readonly POS_CODEC = "Lucene41PostingsWriterPos";
  /** @internal */ static readonly PAY_CODEC = "Lucene41PostingsWriterPay";

  // Increment version to change it
  /** @internal */ static readonly VERSION_START = 0;
  /** @internal */ static readonly VERSION_META_ARRAY = 1;
  /** @internal */ static readonly VERSION_CHECKSUM = 2;
  /** @internal */ static readonly VERSION_CURRENT = Lucene41PostingsFormat.VERSION_CHECKSUM;

  // NOTE: must be multiple of 64 because of PackedInts long-aligned encoding/decoding
  static readonly BLOCK_SIZE = 128;

  /** Creates {@code Lucene41PostingsFormat}. */
  constructor() {
    super("Lucene41");
  }

  override toString(): string {
    return this.getName() + "(blocksize=" + Lucene41PostingsFormat.BLOCK_SIZE + ")";
  }

  fieldsConsumer(_state: unknown): never {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }

  fieldsProducer(state: SegmentReadState): FieldsProducer {
    const postingsReader: PostingsReaderBase = new Lucene41PostingsReader(state.directory, state.fieldInfos, state.segmentInfo, state.context, state.segmentSuffix);
    let success = false;
    try {
      const ret: FieldsProducer = new Lucene40BlockTreeTermsReader(postingsReader, state);
      success = true;
      return ret;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(postingsReader);
      }
    }
  }
}
