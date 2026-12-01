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

// Port of org.apache.lucene.codecs.PostingsReaderBase (Lucene 5.2.1).
// Deviation: the per-term "longs" array is a number[] (values are file offsets and doc/pos deltas, < 2^53).

import type { FieldInfo } from "../index/FieldInfo.js";
import type { PostingsEnum } from "../index/PostingsEnum.js";
import type { SegmentReadState } from "../index/SegmentReadState.js";
import type { Closeable } from "../io/Closeable.js";
import type { DataInput } from "../store/DataInput.js";
import type { IndexInput } from "../store/IndexInput.js";
import type { Accountable } from "../util/Accountable.js";
import type { Bits } from "../util/Bits.js";
import type { BlockTermState } from "./BlockTermState.js";

/**
 * The core terms dictionaries (BlockTermsReader, BlockTreeTermsReader) interact with a single instance of this class
 * to manage creation of {@link PostingsEnum}s. It also decodes per-term metadata.
 * @lucene.experimental
 */
export abstract class PostingsReaderBase implements Closeable, Accountable {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Performs any initialization, such as reading and verifying the header from the provided terms dictionary {@link IndexInput}. */
  abstract init(termsIn: IndexInput, state: SegmentReadState): void;

  /** Return a newly created empty TermState */
  abstract newTermState(): BlockTermState;

  /** Actually decode metadata for next term */
  abstract decodeTerm(longs: number[], input: DataInput, fieldInfo: FieldInfo, state: BlockTermState, absolute: boolean): void;

  /** Must fully consume state, since after this call that TermState may be reused. */
  abstract postings(fieldInfo: FieldInfo, state: BlockTermState, skipDocs: Bits | null, reuse: PostingsEnum | null, flags: number): PostingsEnum;

  /**
   * Checks consistency of this reader.
   * <p>Note that this may be costly in terms of I/O, e.g. may involve computing a checksum value against large data files.</p>
   * @lucene.internal
   */
  abstract checkIntegrity(): void;

  abstract close(): void;

  abstract ramBytesUsed(): number;
  abstract getChildResources(): readonly Accountable[];
}
