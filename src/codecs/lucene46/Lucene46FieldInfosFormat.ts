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
// Port of org.apache.lucene.codecs.lucene46.Lucene46FieldInfosFormat (Lucene 5.2.1, backward-codecs). Read only.
// Note: DataInput.readByte() is unsigned here, so the byte flag OMIT_POSITIONS (-128) is 0x80.

import { CodecUtil } from "../CodecUtil.js";
import { FieldInfosFormat } from "../FieldInfosFormat.js";
import { UndeadNormsProducer } from "../UndeadNormsProducer.js";
import { UnsupportedOperationException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { DocValuesType } from "../../index/DocValuesType.js";
import { FieldInfo } from "../../index/FieldInfo.js";
import { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";


/**
 * Lucene 4.6 Field Infos format.
 * @deprecated Only for reading old 4.6-4.11 segments
 */
export class Lucene46FieldInfosFormat extends FieldInfosFormat {
  /** Extension of field infos */
  static readonly EXTENSION = "fnm";

  // Codec header
  static readonly CODEC_NAME = "Lucene46FieldInfos";
  static readonly FORMAT_START = 0;
  static readonly FORMAT_CHECKSUM = 1;
  static readonly FORMAT_SORTED_NUMERIC = 2;
  static readonly FORMAT_CURRENT = Lucene46FieldInfosFormat.FORMAT_SORTED_NUMERIC;

  // Field flags
  static readonly IS_INDEXED = 0x1;
  static readonly STORE_TERMVECTOR = 0x2;
  static readonly STORE_OFFSETS_IN_POSTINGS = 0x4;
  static readonly OMIT_NORMS = 0x10;
  static readonly STORE_PAYLOADS = 0x20;
  static readonly OMIT_TERM_FREQ_AND_POSITIONS = 0x40;
  /** (Java: byte -128) */
  static readonly OMIT_POSITIONS = 0x80;

  /** Sole constructor. */
  constructor() {
    super();
  }

  read(directory: Directory, segmentInfo: SegmentInfo, segmentSuffix: string, context: IOContext): FieldInfos {
    const fileName = IndexFileNames.segmentFileName(segmentInfo.name, segmentSuffix, Lucene46FieldInfosFormat.EXTENSION)!;
    const input = directory.openChecksumInput(fileName, context);
    try {
      const codecVersion = CodecUtil.checkHeader(input, Lucene46FieldInfosFormat.CODEC_NAME, Lucene46FieldInfosFormat.FORMAT_START, Lucene46FieldInfosFormat.FORMAT_CURRENT);

      const size = input.readVInt(); // read in the size
      const infos: FieldInfo[] = new Array<FieldInfo>(size);

      for (let i = 0; i < size; i++) {
        const name = input.readString();
        const fieldNumber = input.readVInt();
        if (fieldNumber < 0) {
          throw new CorruptIndexException("invalid field number for field: " + name + ", fieldNumber=" + fieldNumber, input);
        }
        const bits = input.readByte();
        const isIndexed = (bits & Lucene46FieldInfosFormat.IS_INDEXED) !== 0;
        const storeTermVector = (bits & Lucene46FieldInfosFormat.STORE_TERMVECTOR) !== 0;
        const omitNorms = (bits & Lucene46FieldInfosFormat.OMIT_NORMS) !== 0;
        let storePayloads = (bits & Lucene46FieldInfosFormat.STORE_PAYLOADS) !== 0;
        let indexOptions: IndexOptions;
        if (!isIndexed) {
          indexOptions = IndexOptions.NONE;
        } else if ((bits & Lucene46FieldInfosFormat.OMIT_TERM_FREQ_AND_POSITIONS) !== 0) {
          indexOptions = IndexOptions.DOCS;
        } else if ((bits & Lucene46FieldInfosFormat.OMIT_POSITIONS) !== 0) {
          indexOptions = IndexOptions.DOCS_AND_FREQS;
        } else if ((bits & Lucene46FieldInfosFormat.STORE_OFFSETS_IN_POSTINGS) !== 0) {
          indexOptions = IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
        } else {
          indexOptions = IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
        }

        // DV Types are packed in one byte
        const val = input.readByte();
        const docValuesType = getDocValuesType(input, val & 0x0f);
        const normsType = getDocValuesType(input, (val >>> 4) & 0x0f);
        const dvGen = Number(input.readLong());
        const attributes = input.readStringStringMap();

        if (isIndexed && omitNorms === false && normsType === DocValuesType.NONE) {
          // Undead norms!  Lucene42NormsProducer will check this and bring norms back from the dead:
          UndeadNormsProducer.setUndead(attributes);
        }

        infos[i] = new FieldInfo(name, fieldNumber, storeTermVector, omitNorms, storePayloads, indexOptions, docValuesType, dvGen, attributes);
        infos[i]!.checkConsistency();
      }

      if (codecVersion >= Lucene46FieldInfosFormat.FORMAT_CHECKSUM) {
        CodecUtil.checkFooter(input);
      } else {
        CodecUtil.checkEOF(input);
      }
      return new FieldInfos(infos);
    } finally {
      input.close();
    }
  }

  write(_directory: Directory, _segmentInfo: SegmentInfo, _segmentSuffix: string, _infos: FieldInfos, _context: IOContext): void {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }
}

function getDocValuesType(input: IndexInput, b: number): DocValuesType {
  if (b === 0) {
    return DocValuesType.NONE;
  } else if (b === 1) {
    return DocValuesType.NUMERIC;
  } else if (b === 2) {
    return DocValuesType.BINARY;
  } else if (b === 3) {
    return DocValuesType.SORTED;
  } else if (b === 4) {
    return DocValuesType.SORTED_SET;
  } else if (b === 5) {
    return DocValuesType.SORTED_NUMERIC;
  } else {
    throw new CorruptIndexException("invalid docvalues byte: " + b, input);
  }
}
