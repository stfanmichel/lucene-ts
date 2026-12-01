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

// Port of org.apache.lucene.index.SegmentReadState (Lucene 5.2.1).

import type { Directory } from "../store/Directory.js";
import type { IOContext } from "../store/IOContext.js";
import type { FieldInfos } from "./FieldInfos.js";
import type { SegmentInfo } from "./SegmentInfo.js";

/**
 * Holder class for common parameters used during read.
 * @lucene.experimental
 */
export class SegmentReadState {
  /** {@link Directory} where this segment is read from. */
  readonly directory: Directory;
  /** {@link SegmentInfo} describing this segment. */
  readonly segmentInfo: SegmentInfo;
  /** {@link FieldInfos} describing all fields in this segment. */
  readonly fieldInfos: FieldInfos;
  /** {@link IOContext} to pass to {@link Directory.openInput}. */
  readonly context: IOContext;
  /**
   * Unique suffix for any postings files read for this segment. {@link PerFieldPostingsFormat} sets this for each of
   * the postings formats it wraps. If you create a new {@link PostingsFormat} then any files you write/read must be
   * derived using this suffix (use {@link IndexFileNames.segmentFileName}).
   */
  readonly segmentSuffix: string;

  /** Create a {@code SegmentReadState}. */
  constructor(dir: Directory, info: SegmentInfo, fieldInfos: FieldInfos, context: IOContext, segmentSuffix?: string);
  /** Create a {@code SegmentReadState} with another segment suffix. */
  constructor(other: SegmentReadState, newSegmentSuffix: string);
  constructor(a: Directory | SegmentReadState, b: SegmentInfo | string, fieldInfos?: FieldInfos, context?: IOContext, segmentSuffix = "") {
    if (a instanceof SegmentReadState) {
      this.directory = a.directory;
      this.segmentInfo = a.segmentInfo;
      this.fieldInfos = a.fieldInfos;
      this.context = a.context;
      this.segmentSuffix = b as string;
    } else {
      this.directory = a;
      this.segmentInfo = b as SegmentInfo;
      this.fieldInfos = fieldInfos!;
      this.context = context!;
      this.segmentSuffix = segmentSuffix;
    }
  }
}
