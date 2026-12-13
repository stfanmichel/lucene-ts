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

// Port of org.apache.lucene.codecs.lucene40.Lucene40SkipListReader (Lucene 5.2.1 backward-codecs).
// Deviations: file pointers are numbers (number[]).

import type { IndexInput } from "../../store/IndexInput.js";
import { MultiLevelSkipListReader } from "../MultiLevelSkipListReader.js";

/**
 * Lucene 4.0 skiplist reader
 * @deprecated Only for reading old 4.0 segments
 */
export class Lucene40SkipListReader extends MultiLevelSkipListReader {
  private currentFieldStoresPayloads = false;
  private currentFieldStoresOffsets = false;
  private freqPointer: number[];
  private proxPointer: number[];
  private payloadLength: number[];
  private offsetLength: number[];

  private lastFreqPointer = 0;
  private lastProxPointer = 0;
  private lastPayloadLength = 0;
  private lastOffsetLength = 0;

  /** Sole constructor. */
  constructor(skipStream: IndexInput, maxSkipLevels: number, skipInterval: number) {
    super(skipStream, maxSkipLevels, skipInterval);
    this.freqPointer = new Array<number>(maxSkipLevels).fill(0);
    this.proxPointer = new Array<number>(maxSkipLevels).fill(0);
    this.payloadLength = new Array<number>(maxSkipLevels).fill(0);
    this.offsetLength = new Array<number>(maxSkipLevels).fill(0);
  }

  /** Per-term initialization. */
  initSkip(skipPointer: number, freqBasePointer: number, proxBasePointer: number, df: number, storesPayloads: boolean, storesOffsets: boolean): void {
    super.init(skipPointer, df);
    this.currentFieldStoresPayloads = storesPayloads;
    this.currentFieldStoresOffsets = storesOffsets;
    this.lastFreqPointer = freqBasePointer;
    this.lastProxPointer = proxBasePointer;

    this.freqPointer.fill(freqBasePointer);
    this.proxPointer.fill(proxBasePointer);
    this.payloadLength.fill(0);
    this.offsetLength.fill(0);
  }

  /** Returns the freq pointer of the doc to which the last call of {@link skipTo} has skipped. */
  getFreqPointer(): number {
    return this.lastFreqPointer;
  }

  /** Returns the prox pointer of the doc to which the last call of {@link skipTo} has skipped. */
  getProxPointer(): number {
    return this.lastProxPointer;
  }

  /** Returns the payload length of the payload stored just before the doc to which the last call of {@link skipTo} has skipped. */
  getPayloadLength(): number {
    return this.lastPayloadLength;
  }

  /** Returns the offset length (endOffset-startOffset) of the position stored just before the doc to which the last call of {@link skipTo} has skipped. */
  getOffsetLength(): number {
    return this.lastOffsetLength;
  }

  protected override seekChild(level: number): void {
    super.seekChild(level);
    this.freqPointer[level] = this.lastFreqPointer;
    this.proxPointer[level] = this.lastProxPointer;
    this.payloadLength[level] = this.lastPayloadLength;
    this.offsetLength[level] = this.lastOffsetLength;
  }

  protected override setLastSkipData(level: number): void {
    super.setLastSkipData(level);
    this.lastFreqPointer = this.freqPointer[level]!;
    this.lastProxPointer = this.proxPointer[level]!;
    this.lastPayloadLength = this.payloadLength[level]!;
    this.lastOffsetLength = this.offsetLength[level]!;
  }

  protected readSkipData(level: number, skipStream: IndexInput): number {
    let delta: number;
    if (this.currentFieldStoresPayloads || this.currentFieldStoresOffsets) {
      // the current field stores payloads and/or offsets.
      // if the doc delta is odd then we have to read the current payload/offset lengths because it differs from the
      // lengths of the previous payload/offset
      delta = skipStream.readVInt();
      if ((delta & 1) !== 0) {
        if (this.currentFieldStoresPayloads) {
          this.payloadLength[level] = skipStream.readVInt();
        }
        if (this.currentFieldStoresOffsets) {
          this.offsetLength[level] = skipStream.readVInt();
        }
      }
      delta >>>= 1;
    } else {
      delta = skipStream.readVInt();
    }

    this.freqPointer[level]! += Number(skipStream.readVLong());
    this.proxPointer[level]! += Number(skipStream.readVLong());

    return delta;
  }
}
