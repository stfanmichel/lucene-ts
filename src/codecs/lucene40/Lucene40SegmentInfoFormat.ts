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
// Port of org.apache.lucene.codecs.lucene40.Lucene40SegmentInfoFormat (Lucene 5.2.1, backward-codecs). Read only.

import { CodecUtil } from "../CodecUtil.js";
import { SegmentInfoFormat } from "../SegmentInfoFormat.js";
import { UnsupportedOperationException, ParseException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { IOUtils } from "../../util/IOUtils.js";
import { Version } from "../../util/Version.js";

/**
 * Lucene 4.0 Segment info format.
 * @deprecated Only for reading old 4.0-4.5 segments
 */
export class Lucene40SegmentInfoFormat extends SegmentInfoFormat {
  /** File extension used to store {@link SegmentInfo}. */
  static readonly SI_EXTENSION = "si";
  static readonly CODEC_NAME = "Lucene40SegmentInfo";
  static readonly VERSION_START = 0;
  static readonly VERSION_CURRENT = Lucene40SegmentInfoFormat.VERSION_START;

  /** Sole constructor. */
  constructor() {
    super();
  }

  read(dir: Directory, segment: string, _segmentID: Uint8Array, context: IOContext): SegmentInfo {
    const fileName = IndexFileNames.segmentFileName(segment, "", Lucene40SegmentInfoFormat.SI_EXTENSION)!;
    const input = dir.openInput(fileName, context);
    let success = false;
    try {
      CodecUtil.checkHeader(input, Lucene40SegmentInfoFormat.CODEC_NAME, Lucene40SegmentInfoFormat.VERSION_START, Lucene40SegmentInfoFormat.VERSION_CURRENT);
      let version: Version;
      try {
        version = Version.parse(input.readString());
      } catch (pe) {
        if (pe instanceof ParseException) throw new CorruptIndexException("unable to parse version string: " + pe.message, input, pe);
        throw pe;
      }
      const docCount = input.readInt();
      if (docCount < 0) {
        throw new CorruptIndexException("invalid docCount: " + docCount, input);
      }
      const isCompoundFile = input.readByte() === SegmentInfo.YES;
      const diagnostics = input.readStringStringMap();
      const attributes = input.readStringStringMap();
      const files = input.readStringSet();

      CodecUtil.checkEOF(input);

      const si = new SegmentInfo(dir, version, segment, docCount, isCompoundFile, null, diagnostics, null, attributes);
      si.setFiles(files);

      success = true;
      return si;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(input);
      } else {
        input.close();
      }
    }
  }

  write(_dir: Directory, _info: SegmentInfo, _ioContext: IOContext): void {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }
}
