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

// Port of org.apache.lucene.codecs.lucene50.Lucene50CompoundFormat (Lucene 5.2.1).
//
// Deviation: Java's try-with-resources on the outputs/inputs are try/finally blocks.

import { CodecUtil } from "../CodecUtil.js";
import { CompoundFormat } from "../CompoundFormat.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import { IOContext } from "../../store/IOContext.js";
import { Lucene50CompoundReader } from "./Lucene50CompoundReader.js";

/**
 * Lucene 5.0 compound file format: <tt>.cfs</tt> (data) and <tt>.cfe</tt> (entries).
 */
export class Lucene50CompoundFormat extends CompoundFormat {
  /** Extension of compound file */
  static readonly DATA_EXTENSION = "cfs";
  /** Extension of compound file entries */
  static readonly ENTRIES_EXTENSION = "cfe";
  static readonly DATA_CODEC = "Lucene50CompoundData";
  static readonly ENTRY_CODEC = "Lucene50CompoundEntries";
  static readonly VERSION_START = 0;
  static readonly VERSION_CURRENT = Lucene50CompoundFormat.VERSION_START;

  /** Sole constructor. */
  constructor() {
    super();
  }

  getCompoundReader(dir: Directory, si: SegmentInfo, context: IOContext): Directory {
    return new Lucene50CompoundReader(dir, si, context);
  }

  write(dir: Directory, si: SegmentInfo, context: IOContext): void {
    const dataFile = IndexFileNames.segmentFileName(si.name, "", Lucene50CompoundFormat.DATA_EXTENSION)!;
    const entriesFile = IndexFileNames.segmentFileName(si.name, "", Lucene50CompoundFormat.ENTRIES_EXTENSION)!;

    const data = dir.createOutput(dataFile, context);
    try {
      const entries = dir.createOutput(entriesFile, context);
      try {
        CodecUtil.writeIndexHeader(data, Lucene50CompoundFormat.DATA_CODEC, Lucene50CompoundFormat.VERSION_CURRENT, si.getId()!, "");
        CodecUtil.writeIndexHeader(entries, Lucene50CompoundFormat.ENTRY_CODEC, Lucene50CompoundFormat.VERSION_CURRENT, si.getId()!, "");

        // write number of files
        entries.writeVInt(si.files().size);
        for (const file of si.files()) {
          // write bytes for file
          const startOffset = data.getFilePointer();
          const input = dir.openInput(file, IOContext.READONCE);
          try {
            data.copyBytes(input, input.length());
          } finally {
            input.close();
          }
          const endOffset = data.getFilePointer();
          const length = endOffset - startOffset;

          // write entry for file
          entries.writeString(IndexFileNames.stripSegmentName(file));
          entries.writeLong(BigInt(startOffset));
          entries.writeLong(BigInt(length));
        }

        CodecUtil.writeFooter(data);
        CodecUtil.writeFooter(entries);
      } finally {
        entries.close();
      }
    } finally {
      data.close();
    }
  }
}
