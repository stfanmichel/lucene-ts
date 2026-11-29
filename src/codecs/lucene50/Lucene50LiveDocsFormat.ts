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

// Port of org.apache.lucene.codecs.lucene50.Lucene50LiveDocsFormat (Lucene 5.2.1).
//
// Deviations: the overload newLiveDocs(Bits existing) is named newLiveDocsFrom; generations are numbers;
// Java's try-with-resources is a try/finally.

import { CodecUtil } from "../CodecUtil.js";
import { LiveDocsFormat } from "../LiveDocsFormat.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentCommitInfo } from "../../index/SegmentCommitInfo.js";
import { AssertionError } from "../../errors.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { Bits } from "../../util/Bits.js";
import { FixedBitSet } from "../../util/FixedBitSet.js";
import type { MutableBits } from "../../util/MutableBits.js";

/**
 * Lucene 5.0 live docs format: <tt>.liv</tt>, Header, Bits (long[]), Footer.
 */
export class Lucene50LiveDocsFormat extends LiveDocsFormat {
  /** extension of live docs */
  private static readonly EXTENSION = "liv";

  /** codec of live docs */
  private static readonly CODEC_NAME = "Lucene50LiveDocs";

  /** supported version range */
  private static readonly VERSION_START = 0;
  private static readonly VERSION_CURRENT = Lucene50LiveDocsFormat.VERSION_START;

  /** Sole constructor. */
  constructor() {
    super();
  }

  newLiveDocs(size: number): MutableBits {
    const bits = new FixedBitSet(size);
    bits.set(0, size);
    return bits;
  }

  newLiveDocsFrom(existing: Bits): MutableBits {
    const fbs = existing as FixedBitSet;
    return fbs.clone();
  }

  readLiveDocs(dir: Directory, info: SegmentCommitInfo, context: IOContext): Bits {
    const gen = info.getDelGen();
    const name = IndexFileNames.fileNameFromGeneration(info.info.name, Lucene50LiveDocsFormat.EXTENSION, gen)!;
    const length = info.info.maxDoc();
    const input = dir.openChecksumInput(name, context);
    try {
      let priorE: unknown = null;
      try {
        CodecUtil.checkIndexHeader(
          input,
          Lucene50LiveDocsFormat.CODEC_NAME,
          Lucene50LiveDocsFormat.VERSION_START,
          Lucene50LiveDocsFormat.VERSION_CURRENT,
          info.info.getId()!,
          gen.toString(36),
        );
        const data = new BigInt64Array(FixedBitSet.bits2words(length));
        for (let i = 0; i < data.length; i++) {
          data[i] = input.readLong();
        }
        const fbs = new FixedBitSet(data, length);
        if (fbs.length() - fbs.cardinality() !== info.getDelCount()) {
          throw new CorruptIndexException(
            "bits.deleted=" + (fbs.length() - fbs.cardinality()) + " info.delcount=" + info.getDelCount(),
            input,
          );
        }
        return fbs;
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(input, priorE);
      }
    } finally {
      input.close();
    }
    throw new AssertionError();
  }

  writeLiveDocs(bits: MutableBits, dir: Directory, info: SegmentCommitInfo, newDelCount: number, context: IOContext): void {
    const gen = info.getNextDelGen();
    const name = IndexFileNames.fileNameFromGeneration(info.info.name, Lucene50LiveDocsFormat.EXTENSION, gen)!;
    const fbs = bits as FixedBitSet;
    if (fbs.length() - fbs.cardinality() !== info.getDelCount() + newDelCount) {
      throw new CorruptIndexException(
        "bits.deleted=" + (fbs.length() - fbs.cardinality()) + " info.delcount=" + info.getDelCount() + " newdelcount=" + newDelCount,
        name,
      );
    }
    const data = fbs.getBits();
    const output = dir.createOutput(name, context);
    try {
      CodecUtil.writeIndexHeader(
        output,
        Lucene50LiveDocsFormat.CODEC_NAME,
        Lucene50LiveDocsFormat.VERSION_CURRENT,
        info.info.getId()!,
        gen.toString(36),
      );
      for (let i = 0; i < data.length; i++) {
        output.writeLong(data[i]);
      }
      CodecUtil.writeFooter(output);
    } finally {
      output.close();
    }
  }

  files(info: SegmentCommitInfo, files: Set<string>): void {
    if (info.hasDeletions()) {
      files.add(IndexFileNames.fileNameFromGeneration(info.info.name, Lucene50LiveDocsFormat.EXTENSION, info.getDelGen())!);
    }
  }
}
