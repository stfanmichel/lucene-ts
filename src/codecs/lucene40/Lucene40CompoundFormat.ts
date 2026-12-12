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
// Port of org.apache.lucene.codecs.lucene40.Lucene40CompoundFormat (Lucene 5.2.1, backward-codecs). Read only.

import { CompoundFormat } from "../CompoundFormat.js";
import { UnsupportedOperationException } from "../../errors.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { Lucene40CompoundReader } from "./Lucene40CompoundReader.js";

/**
 * Lucene 4.0 compound file format
 * @deprecated only for reading old 4.x segments
 */
export class Lucene40CompoundFormat extends CompoundFormat {
  /** Extension of compound file */
  static readonly COMPOUND_FILE_EXTENSION = Lucene40CompoundReader.COMPOUND_FILE_EXTENSION;
  /** Extension of compound file entries */
  static readonly COMPOUND_FILE_ENTRIES_EXTENSION = Lucene40CompoundReader.COMPOUND_FILE_ENTRIES_EXTENSION;

  /** Sole constructor. */
  constructor() {
    super();
  }

  getCompoundReader(dir: Directory, si: SegmentInfo, context: IOContext): Directory {
    const fileName = IndexFileNames.segmentFileName(si.name, "", Lucene40CompoundFormat.COMPOUND_FILE_EXTENSION)!;
    return new Lucene40CompoundReader(dir, fileName, context);
  }

  write(_dir: Directory, _si: SegmentInfo, _context: IOContext): void {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }
}
