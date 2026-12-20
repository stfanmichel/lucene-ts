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

// Port of org.apache.lucene.codecs.lucene40.Lucene40TermVectorsFormat (Lucene 5.2.1 backward-codecs).
// Read side only: vectorsWriter is not ported.

import type { FieldInfos } from "../../index/FieldInfos.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { TermVectorsFormat } from "../TermVectorsFormat.js";
import type { TermVectorsReader } from "../TermVectorsReader.js";
import { Lucene40TermVectorsReader } from "./Lucene40TermVectorsReader.js";

/**
 * Lucene 4.0 Term Vectors format.
 * @deprecated Only for reading old 4.0 and 4.1 segments
 */
export class Lucene40TermVectorsFormat extends TermVectorsFormat {
  /** Sole constructor. */
  constructor() {
    super();
  }

  vectorsReader(directory: Directory, segmentInfo: SegmentInfo, fieldInfos: FieldInfos, context: IOContext): TermVectorsReader {
    return new Lucene40TermVectorsReader(directory, segmentInfo, fieldInfos, context);
  }
}
