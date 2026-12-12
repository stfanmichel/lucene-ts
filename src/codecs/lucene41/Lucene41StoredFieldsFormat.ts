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
// Port of org.apache.lucene.codecs.lucene41.Lucene41StoredFieldsFormat (Lucene 5.2.1, backward-codecs). Read only.

import type { FieldInfos } from "../../index/FieldInfos.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { CompressionMode } from "../compressing/CompressionMode.js";
import { StoredFieldsFormat } from "../StoredFieldsFormat.js";
import type { StoredFieldsReader } from "../StoredFieldsReader.js";
import { Lucene41StoredFieldsReader } from "./Lucene41StoredFieldsReader.js";

/**
 * Lucene 4.1 stored fields format.
 * @deprecated only for reading old 4.x segments
 */
export class Lucene41StoredFieldsFormat extends StoredFieldsFormat {
  static readonly FORMAT_NAME = "Lucene41StoredFields";
  static readonly SEGMENT_SUFFIX = "";
  static readonly COMPRESSION_MODE: CompressionMode = CompressionMode.FAST;
  static readonly CHUNK_SIZE = 1 << 14;

  constructor() {
    super();
  }

  fieldsReader(directory: Directory, si: SegmentInfo, fn: FieldInfos, context: IOContext): StoredFieldsReader {
    return new Lucene41StoredFieldsReader(directory, si, Lucene41StoredFieldsFormat.SEGMENT_SUFFIX, fn, context, Lucene41StoredFieldsFormat.FORMAT_NAME, Lucene41StoredFieldsFormat.COMPRESSION_MODE);
  }

  override toString(): string {
    return "Lucene41StoredFieldsFormat(compressionMode=" + Lucene41StoredFieldsFormat.COMPRESSION_MODE + ", chunkSize=" + Lucene41StoredFieldsFormat.CHUNK_SIZE + ")";
  }
}
