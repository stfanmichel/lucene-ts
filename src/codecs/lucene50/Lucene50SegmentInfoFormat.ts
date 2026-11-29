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

// Port of org.apache.lucene.codecs.lucene50.Lucene50SegmentInfoFormat (Lucene 5.2.1).
//
// Deviation: Java's try-with-resources on the input is a try/finally (a close() failure replaces the body's
// exception instead of being suppressed).

import { CodecUtil } from "../CodecUtil.js";
import { SegmentInfoFormat } from "../SegmentInfoFormat.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { SegmentInfo } from "../../index/SegmentInfo.js";
import { IllegalArgumentException } from "../../errors.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { lassert } from "../../util/assertions.js";
import { Version } from "../../util/Version.js";

/**
 * Lucene 5.0 Segment info format.
 * <p>Files: <tt>.si</tt>: Header, SegVersion, SegSize, IsCompoundFile, Diagnostics, Files, Attributes, Footer</p>
 */
export class Lucene50SegmentInfoFormat extends SegmentInfoFormat {
  /** File extension used to store {@link SegmentInfo}. */
  static readonly SI_EXTENSION = "si";
  static readonly CODEC_NAME = "Lucene50SegmentInfo";
  static readonly VERSION_START = 0;
  static readonly VERSION_SAFE_MAPS = 1;
  static readonly VERSION_CURRENT = Lucene50SegmentInfoFormat.VERSION_SAFE_MAPS;

  /** Sole constructor. */
  constructor() {
    super();
  }

  read(dir: Directory, segment: string, segmentID: Uint8Array, context: IOContext): SegmentInfo {
    const fileName = IndexFileNames.segmentFileName(segment, "", Lucene50SegmentInfoFormat.SI_EXTENSION)!;
    const input = dir.openChecksumInput(fileName, context);
    try {
      let priorE: unknown = null;
      let si: SegmentInfo | null = null;
      try {
        const format = CodecUtil.checkIndexHeader(
          input,
          Lucene50SegmentInfoFormat.CODEC_NAME,
          Lucene50SegmentInfoFormat.VERSION_START,
          Lucene50SegmentInfoFormat.VERSION_CURRENT,
          segmentID,
          "",
        );
        const major = input.readInt();
        const minor = input.readInt();
        const bugfix = input.readInt();
        const version = Version.fromBits(major, minor, bugfix);

        const docCount = input.readInt();
        if (docCount < 0) {
          throw new CorruptIndexException("invalid docCount: " + docCount, input);
        }
        const isCompoundFile = input.readByte() === SegmentInfo.YES;

        let diagnostics: Map<string, string>;
        let files: ReadonlySet<string>;
        let attributes: Map<string, string>;

        if (format >= Lucene50SegmentInfoFormat.VERSION_SAFE_MAPS) {
          diagnostics = input.readMapOfStrings() as Map<string, string>;
          files = input.readSetOfStrings();
          attributes = input.readMapOfStrings() as Map<string, string>;
        } else {
          diagnostics = input.readStringStringMap();
          files = input.readStringSet();
          attributes = input.readStringStringMap();
        }

        si = new SegmentInfo(dir, version, segment, docCount, isCompoundFile, null, diagnostics, segmentID, attributes);
        si.setFiles(files);
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(input, priorE);
      }
      return si!;
    } finally {
      input.close();
    }
  }

  write(dir: Directory, si: SegmentInfo, ioContext: IOContext): void {
    const fileName = IndexFileNames.segmentFileName(si.name, "", Lucene50SegmentInfoFormat.SI_EXTENSION)!;
    si.addFile(fileName);

    const output = dir.createOutput(fileName, ioContext);
    try {
      const version = si.getVersion();
      CodecUtil.writeIndexHeader(
        output,
        Lucene50SegmentInfoFormat.CODEC_NAME,
        Lucene50SegmentInfoFormat.VERSION_CURRENT,
        si.getId()!,
        "",
      );
      if (version.major < 5) {
        throw new IllegalArgumentException("invalid major version: should be >= 5 but got: " + version.major + " segment=" + si);
      }
      // Write the Lucene version that created this segment, since 3.1
      output.writeInt(version.major);
      output.writeInt(version.minor);
      output.writeInt(version.bugfix);
      lassert(() => version.prerelease === 0);
      output.writeInt(si.maxDoc());

      output.writeByte(si.getUseCompoundFile() ? SegmentInfo.YES : SegmentInfo.NO);
      output.writeMapOfStrings(si.getDiagnostics());
      const files = si.files();
      for (const file of files) {
        if (IndexFileNames.parseSegmentName(file) !== si.name) {
          throw new IllegalArgumentException(
            "invalid files: expected segment=" + si.name + ", got=[" + Array.from(files).join(", ") + "]",
          );
        }
      }
      output.writeSetOfStrings(files);
      output.writeMapOfStrings(si.getAttributes());
      CodecUtil.writeFooter(output);
    } finally {
      output.close();
    }
  }
}
