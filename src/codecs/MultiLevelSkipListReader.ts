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

// Port of org.apache.lucene.codecs.MultiLevelSkipListReader (Lucene 5.2.1).
// Deviation: skip pointers are numbers (file positions).

import type { Closeable } from "../io/Closeable.js";
import { BufferedIndexInput } from "../store/BufferedIndexInput.js";
import { IndexInput } from "../store/IndexInput.js";
import { UnsupportedOperationException } from "../errors.js";
import { lassert } from "../util/assertions.js";
import { MathUtil } from "../util/MathUtil.js";

/**
 * This abstract class reads skip lists with multiple levels.
 * <p>See {@link MultiLevelSkipListWriter} for the information about the encoding of the multi level skip lists.</p>
 * <p>Subclasses must implement the abstract method {@link readSkipData} for the actual skip data reading logic.</p>
 * @lucene.experimental
 */
export abstract class MultiLevelSkipListReader implements Closeable {
  /** the maximum number of skip levels possible for this index */
  protected maxNumberOfSkipLevels: number;

  // number of levels in this skip list
  private numberOfSkipLevels = 0;

  // Expert: defines the number of top skip levels to buffer in memory. Reducing this number results in less memory
  // usage, but possibly slower performance due to more random I/Os.
  private numberOfLevelsToBuffer = 1;

  private docCount = 0;
  private haveSkipped = false;

  private skipStream: (IndexInput | null)[]; // skipStream for each level
  private skipPointer: number[]; // the start pointer of each skip level
  private skipInterval: number[]; // skipInterval of each level
  private numSkipped: number[]; // number of docs skipped per level

  protected skipDoc: number[]; // doc id of current skip entry per level
  private lastDoc = 0; // doc id of last read skip entry with docId <= target
  private childPointer: number[]; // child pointer of current skip entry per level
  private lastChildPointer = 0; // childPointer of last read skip entry with docId <= target

  private inputIsBuffered: boolean;
  private readonly skipMultiplier: number;

  /** Creates a {@code MultiLevelSkipListReader}. */
  protected constructor(skipStream: IndexInput, maxSkipLevels: number, skipInterval: number, skipMultiplier: number = skipInterval) {
    this.skipStream = new Array<IndexInput | null>(maxSkipLevels).fill(null);
    this.skipPointer = new Array<number>(maxSkipLevels).fill(0);
    this.childPointer = new Array<number>(maxSkipLevels).fill(0);
    this.numSkipped = new Array<number>(maxSkipLevels).fill(0);
    this.maxNumberOfSkipLevels = maxSkipLevels;
    this.skipInterval = new Array<number>(maxSkipLevels).fill(0);
    this.skipMultiplier = skipMultiplier;
    this.skipStream[0] = skipStream;
    this.inputIsBuffered = skipStream instanceof BufferedIndexInput;
    this.skipInterval[0] = skipInterval;
    for (let i = 1; i < maxSkipLevels; i++) {
      // cache skip intervals
      this.skipInterval[i] = Math.imul(this.skipInterval[i - 1]!, skipMultiplier);
    }
    this.skipDoc = new Array<number>(maxSkipLevels).fill(0);
  }

  /** Returns the id of the doc to which the last call of {@link skipTo} has skipped. */
  getDoc(): number {
    return this.lastDoc;
  }

  /**
   * Skips entries to the first beyond the current whose document number is greater than or equal to
   * <i>target</i>. Returns the current doc count.
   */
  skipTo(target: number): number {
    if (!this.haveSkipped) {
      // first time, load skip levels
      this.loadSkipLevels();
      this.haveSkipped = true;
    }

    // walk up the levels until highest level is found that has a skip for this target
    let level = 0;
    while (level < this.numberOfSkipLevels - 1 && target > this.skipDoc[level + 1]!) {
      level++;
    }

    while (level >= 0) {
      if (target > this.skipDoc[level]!) {
        if (!this.loadNextSkip(level)) {
          continue;
        }
      } else {
        // no more skips on this level, go down one level
        if (level > 0 && this.lastChildPointer > this.skipStream[level - 1]!.getFilePointer()) {
          this.seekChild(level - 1);
        }
        level--;
      }
    }

    return this.numSkipped[0]! - this.skipInterval[0]! - 1;
  }

  private loadNextSkip(level: number): boolean {
    // we have to skip, the target document is greater than the current skip list entry
    this.setLastSkipData(level);

    this.numSkipped[level]! += this.skipInterval[level]!;

    if (this.numSkipped[level]! > this.docCount) {
      // this skip list is exhausted
      this.skipDoc[level] = 2147483647;
      if (this.numberOfSkipLevels > level) this.numberOfSkipLevels = level;
      return false;
    }

    // read next skip entry
    this.skipDoc[level]! += this.readSkipData(level, this.skipStream[level]!);

    if (level !== 0) {
      // read the child pointer if we are not on the leaf level
      this.childPointer[level] = Number(this.skipStream[level]!.readVLong()) + this.skipPointer[level - 1]!;
    }

    return true;
  }

  /** Seeks the skip entry on the given level */
  protected seekChild(level: number): void {
    this.skipStream[level]!.seek(this.lastChildPointer);
    this.numSkipped[level] = this.numSkipped[level + 1]! - this.skipInterval[level + 1]!;
    this.skipDoc[level] = this.lastDoc;
    if (level > 0) {
      this.childPointer[level] = Number(this.skipStream[level]!.readVLong()) + this.skipPointer[level - 1]!;
    }
  }

  close(): void {
    for (let i = 1; i < this.skipStream.length; i++) {
      if (this.skipStream[i] !== null) {
        this.skipStream[i]!.close();
      }
    }
  }

  /** Initializes the reader, for reuse on a new term. */
  init(skipPointer: number, df: number): void {
    this.skipPointer[0] = skipPointer;
    this.docCount = df;
    lassert(
      () => skipPointer >= 0 && skipPointer <= this.skipStream[0]!.length(),
      () => "invalid skip pointer: " + skipPointer + ", length=" + this.skipStream[0]!.length(),
    );
    this.skipDoc.fill(0);
    this.numSkipped.fill(0);
    this.childPointer.fill(0);

    this.haveSkipped = false;
    for (let i = 1; i < this.numberOfSkipLevels; i++) {
      this.skipStream[i] = null;
    }
  }

  /** Loads the skip levels */
  private loadSkipLevels(): void {
    if (this.docCount <= this.skipInterval[0]!) {
      this.numberOfSkipLevels = 1;
    } else {
      this.numberOfSkipLevels = 1 + MathUtil.log(Math.trunc(this.docCount / this.skipInterval[0]!), this.skipMultiplier);
    }

    if (this.numberOfSkipLevels > this.maxNumberOfSkipLevels) {
      this.numberOfSkipLevels = this.maxNumberOfSkipLevels;
    }

    this.skipStream[0]!.seek(this.skipPointer[0]!);

    let toBuffer = this.numberOfLevelsToBuffer;

    for (let i = this.numberOfSkipLevels - 1; i > 0; i--) {
      // the length of the current level
      const length = Number(this.skipStream[0]!.readVLong());

      // the start pointer of the current level
      this.skipPointer[i] = this.skipStream[0]!.getFilePointer();
      if (toBuffer > 0) {
        // buffer this level
        this.skipStream[i] = new SkipBuffer(this.skipStream[0]!, length);
        toBuffer--;
      } else {
        // clone this stream, it is already at the start of the current level
        this.skipStream[i] = this.skipStream[0]!.clone();
        if (this.inputIsBuffered && length < BufferedIndexInput.BUFFER_SIZE) {
          (this.skipStream[i] as BufferedIndexInput).setBufferSize(Math.max(BufferedIndexInput.MIN_BUFFER_SIZE, length));
        }

        // move base stream beyond the current level
        this.skipStream[0]!.seek(this.skipStream[0]!.getFilePointer() + length);
      }
    }

    // use base stream for the lowest level
    this.skipPointer[0] = this.skipStream[0]!.getFilePointer();
  }

  /**
   * Subclasses must implement the actual skip data encoding in this method.
   * @param level the level skip data shall be read from
   * @param skipStream the skip stream to read from
   */
  protected abstract readSkipData(level: number, skipStream: IndexInput): number;

  /** Copies the values of the last read skip entry on this level */
  protected setLastSkipData(level: number): void {
    this.lastDoc = this.skipDoc[level]!;
    this.lastChildPointer = this.childPointer[level]!;
  }
}

/** used to buffer the top skip levels */
class SkipBuffer extends IndexInput {
  private data: Uint8Array | null;
  private readonly pointer: number;
  private pos = 0;

  constructor(input: IndexInput, length: number) {
    super("SkipBuffer on " + input);
    this.data = new Uint8Array(length);
    this.pointer = input.getFilePointer();
    input.readBytes(this.data, 0, length);
  }

  close(): void {
    this.data = null;
  }

  getFilePointer(): number {
    return this.pointer + this.pos;
  }

  length(): number {
    return this.data!.length;
  }

  readByte(): number {
    return this.data![this.pos++]!;
  }

  readBytes(b: Uint8Array, offset: number, len: number): void {
    b.set(this.data!.subarray(this.pos, this.pos + len), offset);
    this.pos += len;
  }

  seek(pos: number): void {
    this.pos = pos - this.pointer;
  }

  slice(_sliceDescription: string | null, _offset: number, _length: number): IndexInput {
    throw new UnsupportedOperationException();
  }
}
