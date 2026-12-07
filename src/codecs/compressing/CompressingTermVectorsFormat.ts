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

// Port of org.apache.lucene.codecs.compressing.CompressingTermVectorsFormat (Lucene 5.2.1) -- READ SIDE.
// vectorsWriter(...) is the write path and is not ported.

import { IllegalArgumentException } from "../../errors.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { TermVectorsFormat } from "../TermVectorsFormat.js";
import type { TermVectorsReader } from "../TermVectorsReader.js";
import { CompressingTermVectorsReader } from "./CompressingTermVectorsReader.js";
import type { CompressionMode } from "./CompressionMode.js";

/** A {@link TermVectorsFormat} that compresses chunks of documents together in order to improve the compression ratio. */
export class CompressingTermVectorsFormat extends TermVectorsFormat {
  private readonly formatName: string;
  private readonly segmentSuffix: string;
  private readonly compressionMode: CompressionMode;
  private readonly chunkSize: number;
  private readonly blockSize: number;

  /**
   * Create a new {@link CompressingTermVectorsFormat}.
   * <p><code>formatName</code> is the name of the format. This name will be used in the file formats to perform
   * {@link CodecUtil.checkIndexHeader codec header checks}.</p>
   * <p>The <code>compressionMode</code> parameter allows you to choose between compression algorithms that have
   * various compression and decompression speeds so that you can pick the one that best fits your indexing and
   * searching throughput. You should never instantiate two {@link CompressingTermVectorsFormat}s that have the same
   * name but different {@link CompressionMode}s.</p>
   * <p><code>chunkSize</code> is the minimum byte size of a chunk of documents. Higher values of <code>chunkSize</code>
   * should improve the compression ratio but will require more memory at indexing time and might make document
   * loading a little slower (depending on the size of your OS cache compared to the size of your index).</p>
   */
  constructor(formatName: string, segmentSuffix: string, compressionMode: CompressionMode, chunkSize: number, blockSize: number) {
    super();
    this.formatName = formatName;
    this.segmentSuffix = segmentSuffix;
    this.compressionMode = compressionMode;
    if (chunkSize < 1) {
      throw new IllegalArgumentException("chunkSize must be >= 1");
    }
    this.chunkSize = chunkSize;
    if (blockSize < 1) {
      throw new IllegalArgumentException("blockSize must be >= 1");
    }
    this.blockSize = blockSize;
  }

  vectorsReader(directory: Directory, segmentInfo: SegmentInfo, fieldInfos: FieldInfos, context: IOContext): TermVectorsReader {
    return new CompressingTermVectorsReader(directory, segmentInfo, this.segmentSuffix, fieldInfos, context, this.formatName, this.compressionMode);
  }

  override toString(): string {
    return this.constructor.name + "(compressionMode=" + this.compressionMode + ", chunkSize=" + this.chunkSize + ", blockSize=" + this.blockSize + ")";
  }
}
