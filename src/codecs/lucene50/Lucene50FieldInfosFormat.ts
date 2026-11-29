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

// Port of org.apache.lucene.codecs.lucene50.Lucene50FieldInfosFormat (Lucene 5.2.1).
//
// Deviations: Java's try-with-resources on the input/output is a try/finally; the byte codes are read unsigned
// (readByte returns 0..255) and converted to Java's signed value in the "invalid ... byte" messages.

import { CodecUtil } from "../CodecUtil.js";
import { FieldInfosFormat } from "../FieldInfosFormat.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { DocValuesType } from "../../index/DocValuesType.js";
import { FieldInfo } from "../../index/FieldInfo.js";
import { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import { AssertionError, IllegalStateException } from "../../errors.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import { lassert } from "../../util/assertions.js";

function sbyte(b: number): number {
  return (b << 24) >> 24;
}

function mapEquals(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    if (!b.has(k) || b.get(k) !== v) return false;
  }
  return true;
}

/**
 * Lucene 5.0 Field Infos format.
 * <p>Field names are stored in the field info file, with suffix <tt>.fnm</tt>.</p>
 */
export class Lucene50FieldInfosFormat extends FieldInfosFormat {
  /** Extension of field infos */
  static readonly EXTENSION = "fnm";

  // Codec header
  static readonly CODEC_NAME = "Lucene50FieldInfos";
  static readonly FORMAT_START = 0;
  static readonly FORMAT_SAFE_MAPS = 1;
  static readonly FORMAT_CURRENT = Lucene50FieldInfosFormat.FORMAT_SAFE_MAPS;

  // Field flags
  static readonly STORE_TERMVECTOR = 0x1;
  static readonly OMIT_NORMS = 0x2;
  static readonly STORE_PAYLOADS = 0x4;

  /** Sole constructor. */
  constructor() {
    super();
  }

  read(directory: Directory, segmentInfo: SegmentInfo, segmentSuffix: string, context: IOContext): FieldInfos {
    const fileName = IndexFileNames.segmentFileName(segmentInfo.name, segmentSuffix, Lucene50FieldInfosFormat.EXTENSION)!;
    const input = directory.openChecksumInput(fileName, context);
    try {
      let priorE: unknown = null;
      let infos: FieldInfo[] | null = null;
      try {
        const format = CodecUtil.checkIndexHeader(
          input,
          Lucene50FieldInfosFormat.CODEC_NAME,
          Lucene50FieldInfosFormat.FORMAT_START,
          Lucene50FieldInfosFormat.FORMAT_CURRENT,
          segmentInfo.getId()!,
          segmentSuffix,
        );

        const size = input.readVInt(); // read in the size
        infos = new Array<FieldInfo>(size);

        // previous field's attribute map, we share when possible:
        let lastAttributes: Map<string, string> = new Map();

        for (let i = 0; i < size; i++) {
          const name = input.readString();
          const fieldNumber = input.readVInt();
          if (fieldNumber < 0) {
            throw new CorruptIndexException("invalid field number for field: " + name + ", fieldNumber=" + fieldNumber, input);
          }
          const bits = input.readByte();
          const storeTermVector = (bits & Lucene50FieldInfosFormat.STORE_TERMVECTOR) !== 0;
          const omitNorms = (bits & Lucene50FieldInfosFormat.OMIT_NORMS) !== 0;
          const storePayloads = (bits & Lucene50FieldInfosFormat.STORE_PAYLOADS) !== 0;

          const indexOptions = Lucene50FieldInfosFormat.getIndexOptions(input, input.readByte());

          // DV Types are packed in one byte
          const docValuesType = Lucene50FieldInfosFormat.getDocValuesType(input, input.readByte());
          const dvGen = Number(input.readLong());
          let attributes: Map<string, string>;
          if (format >= Lucene50FieldInfosFormat.FORMAT_SAFE_MAPS) {
            attributes = input.readMapOfStrings() as Map<string, string>;
          } else {
            attributes = input.readStringStringMap();
          }
          // just use the last field's map if its the same
          if (mapEquals(attributes, lastAttributes)) {
            attributes = lastAttributes;
          }
          lastAttributes = attributes;
          try {
            infos[i] = new FieldInfo(name, fieldNumber, storeTermVector, omitNorms, storePayloads, indexOptions, docValuesType, dvGen, attributes);
            infos[i].checkConsistency();
          } catch (e) {
            if (e instanceof IllegalStateException) {
              throw new CorruptIndexException("invalid fieldinfo for field: " + name + ", fieldNumber=" + fieldNumber, input, e);
            }
            throw e;
          }
        }
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(input, priorE);
      }
      return new FieldInfos(infos!);
    } finally {
      input.close();
    }
  }

  private static docValuesByte(type: DocValuesType): number {
    switch (type) {
      case DocValuesType.NONE:
        return 0;
      case DocValuesType.NUMERIC:
        return 1;
      case DocValuesType.BINARY:
        return 2;
      case DocValuesType.SORTED:
        return 3;
      case DocValuesType.SORTED_SET:
        return 4;
      case DocValuesType.SORTED_NUMERIC:
        return 5;
      default:
        throw new AssertionError("unhandled DocValuesType: " + DocValuesType[type]);
    }
  }

  private static getDocValuesType(input: IndexInput, b: number): DocValuesType {
    switch (b) {
      case 0:
        return DocValuesType.NONE;
      case 1:
        return DocValuesType.NUMERIC;
      case 2:
        return DocValuesType.BINARY;
      case 3:
        return DocValuesType.SORTED;
      case 4:
        return DocValuesType.SORTED_SET;
      case 5:
        return DocValuesType.SORTED_NUMERIC;
      default:
        throw new CorruptIndexException("invalid docvalues byte: " + sbyte(b), input);
    }
  }

  private static indexOptionsByte(indexOptions: IndexOptions): number {
    switch (indexOptions) {
      case IndexOptions.NONE:
        return 0;
      case IndexOptions.DOCS:
        return 1;
      case IndexOptions.DOCS_AND_FREQS:
        return 2;
      case IndexOptions.DOCS_AND_FREQS_AND_POSITIONS:
        return 3;
      case IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS:
        return 4;
      default:
        throw new AssertionError("unhandled IndexOptions: " + IndexOptions[indexOptions]);
    }
  }

  private static getIndexOptions(input: IndexInput, b: number): IndexOptions {
    switch (b) {
      case 0:
        return IndexOptions.NONE;
      case 1:
        return IndexOptions.DOCS;
      case 2:
        return IndexOptions.DOCS_AND_FREQS;
      case 3:
        return IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
      case 4:
        return IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
      default:
        // BUG
        throw new CorruptIndexException("invalid IndexOptions byte: " + sbyte(b), input);
    }
  }

  write(directory: Directory, segmentInfo: SegmentInfo, segmentSuffix: string, infos: FieldInfos, context: IOContext): void {
    const fileName = IndexFileNames.segmentFileName(segmentInfo.name, segmentSuffix, Lucene50FieldInfosFormat.EXTENSION)!;
    const output = directory.createOutput(fileName, context);
    try {
      CodecUtil.writeIndexHeader(
        output,
        Lucene50FieldInfosFormat.CODEC_NAME,
        Lucene50FieldInfosFormat.FORMAT_CURRENT,
        segmentInfo.getId()!,
        segmentSuffix,
      );
      output.writeVInt(infos.size());
      for (const fi of infos) {
        fi.checkConsistency();

        output.writeString(fi.name);
        output.writeVInt(fi.number);

        let bits = 0x0;
        if (fi.hasVectors()) bits |= Lucene50FieldInfosFormat.STORE_TERMVECTOR;
        if (fi.omitsNorms()) bits |= Lucene50FieldInfosFormat.OMIT_NORMS;
        if (fi.hasPayloads()) bits |= Lucene50FieldInfosFormat.STORE_PAYLOADS;
        output.writeByte(bits);

        output.writeByte(Lucene50FieldInfosFormat.indexOptionsByte(fi.getIndexOptions()));

        // pack the DV type and hasNorms in one byte
        output.writeByte(Lucene50FieldInfosFormat.docValuesByte(fi.getDocValuesType()));
        output.writeLong(BigInt(fi.getDocValuesGen()));
        output.writeMapOfStrings(fi.attributes());
      }
      CodecUtil.writeFooter(output);
    } finally {
      output.close();
    }
  }
}

lassert(() => Object.keys(DocValuesType).filter((k) => isNaN(Number(k))).length === 6);
lassert(() => Object.keys(IndexOptions).filter((k) => isNaN(Number(k))).length === 5);
