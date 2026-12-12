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
// Port of org.apache.lucene.codecs.lucene40.Lucene40LiveDocsFormat (Lucene 5.2.1, backward-codecs). Read only
// (writeLiveDocs throws). The overload newLiveDocs(Bits existing) is named newLiveDocsFrom.

import { LiveDocsFormat } from "../LiveDocsFormat.js";
import { UnsupportedOperationException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentCommitInfo } from "../../index/SegmentCommitInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { Bits } from "../../util/Bits.js";
import type { MutableBits } from "../../util/MutableBits.js";
import { BitVector } from "./BitVector.js";

/**
 * Lucene 4.0 Live Documents Format.
 * @deprecated only for reading old 4.x segments
 */
export class Lucene40LiveDocsFormat extends LiveDocsFormat {
  /** Extension of deletes */
  static readonly DELETES_EXTENSION = "del";

  /** Sole constructor. */
  constructor() {
    super();
  }

  newLiveDocs(size: number): MutableBits {
    const bitVector = new BitVector(size);
    bitVector.invertAll();
    return bitVector;
  }

  newLiveDocsFrom(existing: Bits): MutableBits {
    const liveDocs = existing as BitVector;
    return liveDocs.clone();
  }

  readLiveDocs(dir: Directory, info: SegmentCommitInfo, context: IOContext): Bits {
    const filename = IndexFileNames.fileNameFromGeneration(info.info.name, Lucene40LiveDocsFormat.DELETES_EXTENSION, info.getDelGen())!;
    const liveDocs = BitVector.read(dir, filename, context);
    if (liveDocs.length() !== info.info.maxDoc()) {
      throw new CorruptIndexException("liveDocs.length()=" + liveDocs.length() + "info.docCount=" + info.info.maxDoc(), filename);
    }
    if (liveDocs.count() !== info.info.maxDoc() - info.getDelCount()) {
      throw new CorruptIndexException(
        "liveDocs.count()=" + liveDocs.count() + " info.docCount=" + info.info.maxDoc() + " info.getDelCount()=" + info.getDelCount(),
        filename,
      );
    }
    return liveDocs;
  }

  writeLiveDocs(_bits: MutableBits, _dir: Directory, _info: SegmentCommitInfo, _newDelCount: number, _context: IOContext): void {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }

  files(info: SegmentCommitInfo, files: Set<string>): void {
    if (info.hasDeletions()) {
      files.add(IndexFileNames.fileNameFromGeneration(info.info.name, Lucene40LiveDocsFormat.DELETES_EXTENSION, info.getDelGen())!);
    }
  }
}
