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

// Port of org.apache.lucene.codecs.lucene50.Lucene50PostingsFormat (Lucene 5.2.1) -- READ SIDE.
// Deviation: fieldsConsumer (the write path: Lucene50PostingsWriter, BlockTreeTermsWriter) is not ported and throws
// UnsupportedOperationException; the file pointers of IntBlockTermState are numbers.

import { IllegalArgumentException, UnsupportedOperationException } from "../../errors.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import type { TermState } from "../../index/TermState.js";
import { IOUtils } from "../../util/IOUtils.js";
import { BlockTermState } from "../BlockTermState.js";
import type { FieldsProducer } from "../FieldsProducer.js";
import type { PostingsReaderBase } from "../PostingsReaderBase.js";
import { PostingsFormat } from "../PostingsFormat.js";
import { BlockTreeTermsReader } from "../blocktree/BlockTreeTermsReader.js";
import { Lucene50PostingsReader } from "./Lucene50PostingsReader.js";

/**
 * Lucene 5.0 postings format, which encodes postings in packed integer blocks for fast decode.
 * See the Java documentation for the file formats (.tim .tip .doc .pos .pay).
 * @lucene.experimental
 */
export class Lucene50PostingsFormat extends PostingsFormat {
  /** Filename extension for document number, frequencies, and skip data. */
  static readonly DOC_EXTENSION = "doc";
  /** Filename extension for positions. */
  static readonly POS_EXTENSION = "pos";
  /** Filename extension for payloads and offsets. */
  static readonly PAY_EXTENSION = "pay";

  /** Fixed packed block size, number of integers encoded in a single packed block. */
  static readonly BLOCK_SIZE = 128;

  /** @internal */ static readonly MAX_SKIP_LEVELS = 10;
  /** @internal */ static readonly TERMS_CODEC = "Lucene50PostingsWriterTerms";
  /** @internal */ static readonly DOC_CODEC = "Lucene50PostingsWriterDoc";
  /** @internal */ static readonly POS_CODEC = "Lucene50PostingsWriterPos";
  /** @internal */ static readonly PAY_CODEC = "Lucene50PostingsWriterPay";
  /** @internal */ static readonly VERSION_START = 0;
  /** @internal */ static readonly VERSION_CURRENT = Lucene50PostingsFormat.VERSION_START;

  private readonly minTermBlockSize: number;
  private readonly maxTermBlockSize: number;

  /** Creates {@code Lucene50PostingsFormat} with default settings. */
  constructor();
  /** Creates {@code Lucene50PostingsFormat} with custom values for {@code minBlockSize} and {@code maxBlockSize} passed to block terms dictionary. */
  constructor(minTermBlockSize: number, maxTermBlockSize: number);
  constructor(minTermBlockSize = 25, maxTermBlockSize = 48) {
    super("Lucene50");
    // BlockTreeTermsWriter.validateSettings
    if (minTermBlockSize <= 1) {
      throw new IllegalArgumentException("minItemsInBlock must be >= 2; got " + minTermBlockSize);
    }
    if (minTermBlockSize > maxTermBlockSize) {
      throw new IllegalArgumentException("maxItemsInBlock must be >= minItemsInBlock; got maxItemsInBlock=" + maxTermBlockSize + " minItemsInBlock=" + minTermBlockSize);
    }
    if (2 * (minTermBlockSize - 1) > maxTermBlockSize) {
      throw new IllegalArgumentException("maxItemsInBlock must be at least 2*(minItemsInBlock-1); got maxItemsInBlock=" + maxTermBlockSize + " minItemsInBlock=" + minTermBlockSize);
    }
    this.minTermBlockSize = minTermBlockSize;
    this.maxTermBlockSize = maxTermBlockSize;
  }

  override toString(): string {
    return this.getName() + "(blocksize=" + Lucene50PostingsFormat.BLOCK_SIZE + ")";
  }

  fieldsConsumer(_state: unknown): never {
    throw new UnsupportedOperationException("writing postings is not ported (read-first port)");
  }

  fieldsProducer(state: SegmentReadState): FieldsProducer {
    const postingsReader: PostingsReaderBase = new Lucene50PostingsReader(state);
    let success = false;
    try {
      const ret = new BlockTreeTermsReader(postingsReader, state);
      success = true;
      return ret;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(postingsReader);
      }
    }
  }
}

/**
 * Holds all state required for {@link Lucene50PostingsReader} to produce a {@link PostingsEnum} without re-seeking the terms dict.
 * @internal
 */
export class IntBlockTermState extends BlockTermState {
  /** file pointer to the start of the doc ids enumeration, in .doc file */
  docStartFP = 0;
  /** file pointer to the start of the positions enumeration, in .pos file */
  posStartFP = 0;
  /** file pointer to the start of the payloads enumeration, in .pay file */
  payStartFP = 0;
  /** file offset for the start of the skip list, relative to docStartFP, if there are more than {@link BLOCK_SIZE} docs; otherwise -1 */
  skipOffset = -1;
  /** file offset for the last position in the last block, if there are more than {@link BLOCK_SIZE} positions; otherwise -1 */
  lastPosBlockOffset = -1;
  /** docid when there is a single pulsed posting, otherwise -1. freq is always implicitly totalTermFreq in this case. */
  singletonDocID = -1;

  /** Sole constructor. */
  constructor() {
    super();
  }

  override clone(): IntBlockTermState {
    const other = new IntBlockTermState();
    other.copyFrom(this);
    return other;
  }

  override copyFrom(_other: TermState): void {
    super.copyFrom(_other);
    const other = _other as IntBlockTermState;
    this.docStartFP = other.docStartFP;
    this.posStartFP = other.posStartFP;
    this.payStartFP = other.payStartFP;
    this.lastPosBlockOffset = other.lastPosBlockOffset;
    this.skipOffset = other.skipOffset;
    this.singletonDocID = other.singletonDocID;
  }

  override toString(): string {
    return (
      super.toString() + " docStartFP=" + this.docStartFP + " posStartFP=" + this.posStartFP + " payStartFP=" + this.payStartFP +
      " lastPosBlockOffset=" + this.lastPosBlockOffset + " singletonDocID=" + this.singletonDocID
    );
  }
}
