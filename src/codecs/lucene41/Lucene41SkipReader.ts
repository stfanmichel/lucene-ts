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

// Port of org.apache.lucene.codecs.lucene41.Lucene41SkipReader (Lucene 5.2.1 backward-codecs).
// Deviation: file pointers are numbers.

import type { IndexInput } from "../../store/IndexInput.js";
import { lassert } from "../../util/assertions.js";
import { MultiLevelSkipListReader } from "../MultiLevelSkipListReader.js";

/**
 * Implements the skip list reader for block postings format that stores positions and payloads.
 * <p>Although this skipper uses MultiLevelSkipListReader as an interface, its definition of skip position will be a
 * little different.</p>
 * @lucene.internal
 */
export class Lucene41SkipReader extends MultiLevelSkipListReader {
  private readonly blockSize: number;

  private readonly docPointer: number[];
  private readonly posPointer: number[] | null;
  private readonly payPointer: number[] | null;
  private readonly posBufferUpto: number[] | null = null;
  private readonly payloadByteUpto: number[] | null = null;

  private lastPosPointer = 0;
  private lastPayPointer = 0;
  private lastPayloadByteUpto = 0;
  private lastDocPointer = 0;
  private lastPosBufferUpto = 0;

  constructor(skipStream: IndexInput, maxSkipLevels: number, blockSize: number, hasPos: boolean, hasOffsets: boolean, hasPayloads: boolean) {
    super(skipStream, maxSkipLevels, blockSize, 8);
    this.blockSize = blockSize;
    this.docPointer = new Array<number>(maxSkipLevels).fill(0);
    if (hasPos) {
      this.posPointer = new Array<number>(maxSkipLevels).fill(0);
      this.posBufferUpto = new Array<number>(maxSkipLevels).fill(0);
      if (hasPayloads) {
        this.payloadByteUpto = new Array<number>(maxSkipLevels).fill(0);
      } else {
        this.payloadByteUpto = null;
      }
      if (hasOffsets || hasPayloads) {
        this.payPointer = new Array<number>(maxSkipLevels).fill(0);
      } else {
        this.payPointer = null;
      }
    } else {
      this.posPointer = null;
      this.payPointer = null;
    }
  }

  /**
   * Trim original docFreq to tell skipReader read proper number of skip points.
   * <p>Since our definition in Lucene41Skip* is a little different from MultiLevelSkip* This trimmed docFreq will
   * prevent skipReader from: 1. silly reading a non-existed skip point after the last block boundary; 2. moving
   * into the vInt block</p>
   */
  protected trim(df: number): number {
    return df % this.blockSize === 0 ? df - 1 : df;
  }

  initSkip(skipPointer: number, docBasePointer: number, posBasePointer: number, payBasePointer: number, df: number): void {
    super.init(skipPointer, this.trim(df));
    this.lastDocPointer = docBasePointer;
    this.lastPosPointer = posBasePointer;
    this.lastPayPointer = payBasePointer;

    this.docPointer.fill(docBasePointer);
    if (this.posPointer !== null) {
      this.posPointer.fill(posBasePointer);
      if (this.payPointer !== null) {
        this.payPointer.fill(payBasePointer);
      }
    } else {
      lassert(() => posBasePointer === 0);
    }
  }

  /** Returns the doc pointer of the doc to which the last call of {@link skipTo} has skipped. */
  getDocPointer(): number {
    return this.lastDocPointer;
  }

  getPosPointer(): number {
    return this.lastPosPointer;
  }

  getPosBufferUpto(): number {
    return this.lastPosBufferUpto;
  }

  getPayPointer(): number {
    return this.lastPayPointer;
  }

  getPayloadByteUpto(): number {
    return this.lastPayloadByteUpto;
  }

  getNextSkipDoc(): number {
    return this.skipDoc[0]!;
  }

  protected override seekChild(level: number): void {
    super.seekChild(level);
    this.docPointer[level] = this.lastDocPointer;
    if (this.posPointer !== null) {
      this.posPointer[level] = this.lastPosPointer;
      this.posBufferUpto![level] = this.lastPosBufferUpto;
      if (this.payloadByteUpto !== null) {
        this.payloadByteUpto[level] = this.lastPayloadByteUpto;
      }
      if (this.payPointer !== null) {
        this.payPointer[level] = this.lastPayPointer;
      }
    }
  }

  protected override setLastSkipData(level: number): void {
    super.setLastSkipData(level);
    this.lastDocPointer = this.docPointer[level]!;

    if (this.posPointer !== null) {
      this.lastPosPointer = this.posPointer[level]!;
      this.lastPosBufferUpto = this.posBufferUpto![level]!;
      if (this.payPointer !== null) {
        this.lastPayPointer = this.payPointer[level]!;
      }
      if (this.payloadByteUpto !== null) {
        this.lastPayloadByteUpto = this.payloadByteUpto[level]!;
      }
    }
  }

  protected readSkipData(level: number, skipStream: IndexInput): number {
    const delta = skipStream.readVInt();
    this.docPointer[level]! += Number(skipStream.readVLong());

    if (this.posPointer !== null) {
      this.posPointer[level]! += Number(skipStream.readVLong());
      this.posBufferUpto![level] = skipStream.readVInt();

      if (this.payloadByteUpto !== null) {
        this.payloadByteUpto[level] = skipStream.readVInt();
      }

      if (this.payPointer !== null) {
        this.payPointer[level]! += Number(skipStream.readVLong());
      }
    }
    return delta;
  }
}
