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
// PLACEHOLDER for org.apache.lucene.codecs.lucene40.Lucene40TermVectorsFormat (Lucene 5.2.1, backward-codecs): not ported yet.

import { UnsupportedOperationException } from "../../errors.js";
import { TermVectorsFormat } from "../TermVectorsFormat.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { TermVectorsReader } from "../TermVectorsReader.js";

/** @deprecated Only for reading old segments */
export class Lucene40TermVectorsFormat extends TermVectorsFormat {
  constructor() {
    super();
  }

  vectorsReader(_directory: Directory, _segmentInfo: SegmentInfo, _fieldInfos: FieldInfos, _context: IOContext): TermVectorsReader {
    throw new UnsupportedOperationException("Lucene40TermVectorsFormat: not ported yet");
  }
}
