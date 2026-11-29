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

// Port of org.apache.lucene.codecs.LiveDocsFormat (Lucene 5.2.1).

import type { SegmentCommitInfo } from "../index/SegmentCommitInfo.js";
import type { Directory } from "../store/Directory.js";
import type { IOContext } from "../store/IOContext.js";
import type { Bits } from "../util/Bits.js";
import type { MutableBits } from "../util/MutableBits.js";

/** Format for live/deleted documents */
export abstract class LiveDocsFormat {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Creates a new MutableBits, with all bits set, for the specified size. */
  abstract newLiveDocs(size: number): MutableBits;

  /** Creates a new mutablebits of the same bits set and size of existing. */
  abstract newLiveDocsFrom(existing: Bits): MutableBits;

  /** Read live docs bits. */
  abstract readLiveDocs(dir: Directory, info: SegmentCommitInfo, context: IOContext): Bits;

  /** Persist live docs bits. Use {@link SegmentCommitInfo#getNextDelGen} to determine the generation of the deletes file you should write to. */
  abstract writeLiveDocs(bits: MutableBits, dir: Directory, info: SegmentCommitInfo, newDelCount: number, context: IOContext): void;

  /** Records all files in use by this {@link SegmentCommitInfo} into the files argument. */
  abstract files(info: SegmentCommitInfo, files: Set<string>): void;
}
