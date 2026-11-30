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

// Port of org.apache.lucene.codecs.compressing.CompressingStoredFieldsFormat (Lucene 5.2.1) -- READ SIDE.
//
// fieldsWriter(...) (CompressingStoredFieldsWriter) is the write path and is not ported yet.

import { IllegalArgumentException } from "../../errors.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { StoredFieldsFormat } from "../StoredFieldsFormat.js";
import type { StoredFieldsReader } from "../StoredFieldsReader.js";
import type { CompressionMode } from "./CompressionMode.js";
import { CompressingStoredFieldsReader } from "./CompressingStoredFieldsReader.js";

/**
 * A {@link StoredFieldsFormat} that compresses documents in chunks in order to improve the compression ratio.
 * <p>For a chunk size of <var>chunkSize</var> bytes, this {@link StoredFieldsFormat} does not support documents
 * larger than (<code>2<sup>31</sup> - chunkSize</code>) bytes.</p>
 * @lucene.experimental
 */
export class CompressingStoredFieldsFormat extends StoredFieldsFormat {
  private readonly formatName: string;
  private readonly segmentSuffix: string;
  private readonly compressionMode: CompressionMode;
  private readonly chunkSize: number;
  private readonly maxDocsPerChunk: number;
  private readonly blockSize: number;

  /** Create a new CompressingStoredFieldsFormat (segmentSuffix defaults to ""). */
  constructor(formatName: string, compressionMode: CompressionMode, chunkSize: number, maxDocsPerChunk: number, blockSize: number);
  constructor(formatName: string, segmentSuffix: string, compressionMode: CompressionMode, chunkSize: number, maxDocsPerChunk: number, blockSize: number);
  constructor(
    formatName: string,
    a: string | CompressionMode,
    b: CompressionMode | number,
    c: number,
    d: number,
    e?: number,
  ) {
    super();
    let segmentSuffix: string;
    let compressionMode: CompressionMode;
    let chunkSize: number;
    let maxDocsPerChunk: number;
    let blockSize: number;
    if (typeof a === "string") {
      segmentSuffix = a;
      compressionMode = b as CompressionMode;
      chunkSize = c;
      maxDocsPerChunk = d;
      blockSize = e!;
    } else {
      segmentSuffix = "";
      compressionMode = a;
      chunkSize = b as number;
      maxDocsPerChunk = c;
      blockSize = d;
    }
    this.formatName = formatName;
    this.segmentSuffix = segmentSuffix;
    this.compressionMode = compressionMode;
    if (chunkSize < 1) {
      throw new IllegalArgumentException("chunkSize must be >= 1");
    }
    this.chunkSize = chunkSize;
    if (maxDocsPerChunk < 1) {
      throw new IllegalArgumentException("maxDocsPerChunk must be >= 1");
    }
    this.maxDocsPerChunk = maxDocsPerChunk;
    if (blockSize < 1) {
      throw new IllegalArgumentException("blockSize must be >= 1");
    }
    this.blockSize = blockSize;
  }

  fieldsReader(directory: Directory, si: SegmentInfo, fn: FieldInfos, context: IOContext): StoredFieldsReader {
    return new CompressingStoredFieldsReader(directory, si, this.segmentSuffix, fn, context, this.formatName, this.compressionMode);
  }

  override toString(): string {
    return (
      "CompressingStoredFieldsFormat(compressionMode=" + this.compressionMode + ", chunkSize=" + this.chunkSize +
      ", maxDocsPerChunk=" + this.maxDocsPerChunk + ", blockSize=" + this.blockSize + ")"
    );
  }
}
