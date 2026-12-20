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

// Port of org.apache.lucene.codecs.lucene42.Lucene42TermVectorsFormat (Lucene 5.2.1, backward-codecs).
// Read side only: vectorsWriter is not ported.

import type { FieldInfos } from "../../index/FieldInfos.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { CompressionMode } from "../compressing/CompressionMode.js";
import { TermVectorsFormat } from "../TermVectorsFormat.js";
import type { TermVectorsReader } from "../TermVectorsReader.js";
import { Lucene42TermVectorsReader } from "./Lucene42TermVectorsReader.js";

/**
 * Lucene 4.2 term vectors format.
 * @deprecated only for reading old segments
 */
export class Lucene42TermVectorsFormat extends TermVectorsFormat {
  // this is actually what 4.2 TVF wrote!
  static readonly FORMAT_NAME = "Lucene41StoredFields";
  static readonly SEGMENT_SUFFIX = "";
  static get COMPRESSION_MODE(): CompressionMode {
    return CompressionMode.FAST;
  }
  static readonly CHUNK_SIZE = 1 << 12;

  constructor() {
    super();
  }

  vectorsReader(directory: Directory, segmentInfo: SegmentInfo, fieldInfos: FieldInfos, context: IOContext): TermVectorsReader {
    return new Lucene42TermVectorsReader(
      directory,
      segmentInfo,
      Lucene42TermVectorsFormat.SEGMENT_SUFFIX,
      fieldInfos,
      context,
      Lucene42TermVectorsFormat.FORMAT_NAME,
      Lucene42TermVectorsFormat.COMPRESSION_MODE,
    );
  }

  override toString(): string {
    return "Lucene42TermVectorsFormat(compressionMode=" + Lucene42TermVectorsFormat.COMPRESSION_MODE + ", chunkSize=" + Lucene42TermVectorsFormat.CHUNK_SIZE + ")";
  }
}
