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
// Port of org.apache.lucene.codecs.lucene40.Lucene40FieldInfosFormat (Lucene 5.2.1, backward-codecs). Read only.
// Note: DataInput.readByte() is unsigned here, so the byte flag OMIT_POSITIONS (-128) is 0x80.

import { CodecUtil } from "../CodecUtil.js";
import { FieldInfosFormat } from "../FieldInfosFormat.js";
import { UndeadNormsProducer } from "../UndeadNormsProducer.js";
import { ArrayIndexOutOfBoundsException, UnsupportedOperationException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { DocValuesType } from "../../index/DocValuesType.js";
import { FieldInfo } from "../../index/FieldInfo.js";
import { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { IOUtils } from "../../util/IOUtils.js";

/** mapping of 4.0 types -> 4.2 types */
export enum LegacyDocValuesType {
  NONE,
  VAR_INTS,
  FLOAT_32,
  FLOAT_64,
  BYTES_FIXED_STRAIGHT,
  BYTES_FIXED_DEREF,
  BYTES_VAR_STRAIGHT,
  BYTES_VAR_DEREF,
  FIXED_INTS_16,
  FIXED_INTS_32,
  FIXED_INTS_64,
  FIXED_INTS_8,
  BYTES_FIXED_SORTED,
  BYTES_VAR_SORTED,
}

const LEGACY_MAPPING: DocValuesType[] = [
  DocValuesType.NONE,
  DocValuesType.NUMERIC,
  DocValuesType.NUMERIC,
  DocValuesType.NUMERIC,
  DocValuesType.BINARY,
  DocValuesType.BINARY,
  DocValuesType.BINARY,
  DocValuesType.BINARY,
  DocValuesType.NUMERIC,
  DocValuesType.NUMERIC,
  DocValuesType.NUMERIC,
  DocValuesType.NUMERIC,
  DocValuesType.SORTED,
  DocValuesType.SORTED,
];

/**
 * Lucene 4.0 Field Infos format.
 * @deprecated Only for reading old 4.0 and 4.1 segments
 */
export class Lucene40FieldInfosFormat extends FieldInfosFormat {
  static readonly LEGACY_DV_TYPE_KEY = "Lucene40FieldInfosFormat.dvtype";
  
  static readonly LEGACY_NORM_TYPE_KEY = "Lucene40FieldInfosFormat.normtype";

  /** Extension of field infos */
  static readonly FIELD_INFOS_EXTENSION = "fnm";
  static readonly CODEC_NAME = "Lucene40FieldInfos";
  static readonly FORMAT_START = 0;
  static readonly FORMAT_CURRENT = Lucene40FieldInfosFormat.FORMAT_START;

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

  read(directory: Directory, segmentInfo: SegmentInfo, _segmentSuffix: string, iocontext: IOContext): FieldInfos {
    const fileName = IndexFileNames.segmentFileName(segmentInfo.name, "", Lucene40FieldInfosFormat.FIELD_INFOS_EXTENSION)!;
    const input = directory.openInput(fileName, iocontext);
    let success = false;
    try {
      CodecUtil.checkHeader(input, Lucene40FieldInfosFormat.CODEC_NAME, Lucene40FieldInfosFormat.FORMAT_START, Lucene40FieldInfosFormat.FORMAT_CURRENT);

      const size = input.readVInt(); // read in the size
      const infos: FieldInfo[] = new Array<FieldInfo>(size);

      for (let i = 0; i < size; i++) {
        const name = input.readString();
        const fieldNumber = input.readVInt();
        if (fieldNumber < 0) {
          throw new CorruptIndexException("invalid field number for field: " + name + ", fieldNumber=" + fieldNumber, input);
        }
        const bits = input.readByte();
        const isIndexed = (bits & Lucene40FieldInfosFormat.IS_INDEXED) !== 0;
        const storeTermVector = (bits & Lucene40FieldInfosFormat.STORE_TERMVECTOR) !== 0;
        const omitNorms = (bits & Lucene40FieldInfosFormat.OMIT_NORMS) !== 0;
        let storePayloads = (bits & Lucene40FieldInfosFormat.STORE_PAYLOADS) !== 0;
        let indexOptions: IndexOptions;
        if (!isIndexed) {
          indexOptions = IndexOptions.NONE;
        } else if ((bits & Lucene40FieldInfosFormat.OMIT_TERM_FREQ_AND_POSITIONS) !== 0) {
          indexOptions = IndexOptions.DOCS;
        } else if ((bits & Lucene40FieldInfosFormat.OMIT_POSITIONS) !== 0) {
          indexOptions = IndexOptions.DOCS_AND_FREQS;
        } else if ((bits & Lucene40FieldInfosFormat.STORE_OFFSETS_IN_POSTINGS) !== 0) {
          indexOptions = IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
        } else {
          indexOptions = IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
        }

        // LUCENE-3027: past indices were able to write
        // storePayloads=true when omitTFAP is also true,
        // which is invalid.  We correct that, here:
        if (isIndexed && indexOptions < IndexOptions.DOCS_AND_FREQS_AND_POSITIONS) {
          storePayloads = false;
        }
        // DV Types are packed in one byte
        const val = input.readByte();
        const oldValuesType = getDocValuesType(val & 0x0f);
        const oldNormsType = getDocValuesType((val >>> 4) & 0x0f);
        const attributes = input.readStringStringMap();
        if (LEGACY_MAPPING[oldValuesType] !== DocValuesType.NONE) {
          attributes.set(Lucene40FieldInfosFormat.LEGACY_DV_TYPE_KEY, LegacyDocValuesType[oldValuesType]!);
        }
        if (LEGACY_MAPPING[oldNormsType] !== DocValuesType.NONE) {
          if (LEGACY_MAPPING[oldNormsType] !== DocValuesType.NUMERIC) {
            throw new CorruptIndexException("invalid norm type: " + LegacyDocValuesType[oldNormsType], input);
          }
          attributes.set(Lucene40FieldInfosFormat.LEGACY_NORM_TYPE_KEY, LegacyDocValuesType[oldNormsType]!);
        }
        if (isIndexed && omitNorms === false && LEGACY_MAPPING[oldNormsType] === DocValuesType.NONE) {
          // Undead norms!  Lucene40NormsReader will check this and bring norms back from the dead:
          UndeadNormsProducer.setUndead(attributes);
        }
        infos[i] = new FieldInfo(name, fieldNumber, storeTermVector, omitNorms, storePayloads, indexOptions, LEGACY_MAPPING[oldValuesType]!, -1, attributes);
        infos[i]!.checkConsistency();
      }

      CodecUtil.checkEOF(input);
      const fieldInfos = new FieldInfos(infos);
      success = true;
      return fieldInfos;
    } finally {
      if (success) {
        input.close();
      } else {
        IOUtils.closeWhileHandlingException(input);
      }
    }
  }

  write(_directory: Directory, _segmentInfo: SegmentInfo, _segmentSuffix: string, _infos: FieldInfos, _context: IOContext): void {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }
}

/** decodes a 4.0 type (Java: LegacyDocValuesType.values()[b]) */
function getDocValuesType(b: number): LegacyDocValuesType {
  if (b >= LEGACY_MAPPING.length) {
    throw new ArrayIndexOutOfBoundsException("Index " + b + " out of bounds for length " + LEGACY_MAPPING.length);
  }
  return b as LegacyDocValuesType;
}
