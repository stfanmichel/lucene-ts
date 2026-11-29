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

// Port of org.apache.lucene.codecs.SegmentInfoFormat (Lucene 5.2.1).

import type { SegmentInfo } from "../index/SegmentInfo.js";
import type { Directory } from "../store/Directory.js";
import type { IOContext } from "../store/IOContext.js";

/**
 * Expert: Controls the format of the {@link SegmentInfo} (segment metadata file).
 * @see SegmentInfo
 */
export abstract class SegmentInfoFormat {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Read {@link SegmentInfo} data from a directory. */
  abstract read(directory: Directory, segmentName: string, segmentID: Uint8Array, context: IOContext): SegmentInfo;

  /**
   * Write {@link SegmentInfo} data. The codec must add its SegmentInfo filename(s) to {@code info} before doing i/o.
   */
  abstract write(dir: Directory, info: SegmentInfo, ioContext: IOContext): void;
}
