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

// Port of org.apache.lucene.index.ReaderSlice (Lucene 5.2.1).

/** Subreader slice from a parent composite reader. @lucene.internal */
export class ReaderSlice {
  static readonly EMPTY_ARRAY: ReaderSlice[] = [];

  /** Document ID this slice starts from. */
  readonly start: number;
  /** Number of documents in this slice. */
  readonly length: number;
  /** Sub-reader index for this slice. */
  readonly readerIndex: number;

  constructor(start: number, length: number, readerIndex: number) {
    this.start = start;
    this.length = length;
    this.readerIndex = readerIndex;
  }

  toString(): string {
    return "slice start=" + this.start + " length=" + this.length + " readerIndex=" + this.readerIndex;
  }
}
