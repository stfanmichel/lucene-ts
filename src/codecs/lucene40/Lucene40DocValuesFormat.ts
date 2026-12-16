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

// Port of org.apache.lucene.codecs.lucene40.Lucene40DocValuesFormat (Lucene 5.2.1 backward-codecs).
// Read side only: fieldsConsumer (writing) is not ported.

import { UnsupportedOperationException } from "../../errors.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { DocValuesFormat } from "../DocValuesFormat.js";
import type { DocValuesProducer } from "../DocValuesProducer.js";
import { Lucene40CompoundFormat } from "./Lucene40CompoundFormat.js";
import { Lucene40DocValuesReader } from "./Lucene40DocValuesReader.js";
import { Lucene40FieldInfosFormat } from "./Lucene40FieldInfosFormat.js";

/**
 * Lucene 4.0 DocValues format.
 * @deprecated Only for reading old 4.0 and 4.1 segments
 */
export class Lucene40DocValuesFormat extends DocValuesFormat {
  /** Maximum length for each binary doc values field. */
  static readonly MAX_BINARY_FIELD_LENGTH = (1 << 15) - 2;

  /** Sole constructor. */
  constructor() {
    super("Lucene40");
  }

  fieldsConsumer(): never {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }

  fieldsProducer(state: SegmentReadState): DocValuesProducer {
    const filename = IndexFileNames.segmentFileName(state.segmentInfo.name, "dv", Lucene40CompoundFormat.COMPOUND_FILE_EXTENSION)!;
    return new Lucene40DocValuesReader(state, filename, Lucene40FieldInfosFormat.LEGACY_DV_TYPE_KEY);
  }

  // constants for VAR_INTS
  static readonly VAR_INTS_CODEC_NAME = "PackedInts";
  static readonly VAR_INTS_VERSION_START = 0;
  static readonly VAR_INTS_VERSION_CURRENT = Lucene40DocValuesFormat.VAR_INTS_VERSION_START;
  static readonly VAR_INTS_PACKED = 0x00;
  static readonly VAR_INTS_FIXED_64 = 0x01;

  // constants for FIXED_INTS_8, FIXED_INTS_16, FIXED_INTS_32, FIXED_INTS_64
  static readonly INTS_CODEC_NAME = "Ints";
  static readonly INTS_VERSION_START = 0;
  static readonly INTS_VERSION_CURRENT = Lucene40DocValuesFormat.INTS_VERSION_START;

  // constants for FLOAT_32, FLOAT_64
  static readonly FLOATS_CODEC_NAME = "Floats";
  static readonly FLOATS_VERSION_START = 0;
  static readonly FLOATS_VERSION_CURRENT = Lucene40DocValuesFormat.FLOATS_VERSION_START;

  // constants for BYTES_FIXED_STRAIGHT
  static readonly BYTES_FIXED_STRAIGHT_CODEC_NAME = "FixedStraightBytes";
  static readonly BYTES_FIXED_STRAIGHT_VERSION_START = 0;
  static readonly BYTES_FIXED_STRAIGHT_VERSION_CURRENT = Lucene40DocValuesFormat.BYTES_FIXED_STRAIGHT_VERSION_START;

  // constants for BYTES_VAR_STRAIGHT
  static readonly BYTES_VAR_STRAIGHT_CODEC_NAME_IDX = "VarStraightBytesIdx";
  static readonly BYTES_VAR_STRAIGHT_CODEC_NAME_DAT = "VarStraightBytesDat";
  static readonly BYTES_VAR_STRAIGHT_VERSION_START = 0;
  static readonly BYTES_VAR_STRAIGHT_VERSION_CURRENT = Lucene40DocValuesFormat.BYTES_VAR_STRAIGHT_VERSION_START;

  // constants for BYTES_FIXED_DEREF
  static readonly BYTES_FIXED_DEREF_CODEC_NAME_IDX = "FixedDerefBytesIdx";
  static readonly BYTES_FIXED_DEREF_CODEC_NAME_DAT = "FixedDerefBytesDat";
  static readonly BYTES_FIXED_DEREF_VERSION_START = 0;
  static readonly BYTES_FIXED_DEREF_VERSION_CURRENT = Lucene40DocValuesFormat.BYTES_FIXED_DEREF_VERSION_START;

  // constants for BYTES_VAR_DEREF
  static readonly BYTES_VAR_DEREF_CODEC_NAME_IDX = "VarDerefBytesIdx";
  static readonly BYTES_VAR_DEREF_CODEC_NAME_DAT = "VarDerefBytesDat";
  static readonly BYTES_VAR_DEREF_VERSION_START = 0;
  static readonly BYTES_VAR_DEREF_VERSION_CURRENT = Lucene40DocValuesFormat.BYTES_VAR_DEREF_VERSION_START;

  // constants for BYTES_FIXED_SORTED
  static readonly BYTES_FIXED_SORTED_CODEC_NAME_IDX = "FixedSortedBytesIdx";
  static readonly BYTES_FIXED_SORTED_CODEC_NAME_DAT = "FixedSortedBytesDat";
  static readonly BYTES_FIXED_SORTED_VERSION_START = 0;
  static readonly BYTES_FIXED_SORTED_VERSION_CURRENT = Lucene40DocValuesFormat.BYTES_FIXED_SORTED_VERSION_START;

  // constants for BYTES_VAR_SORTED
  // NOTE this IS NOT A BUG, 4.0 actually screwed this up (the same codec names as VAR_DEREF)
  static readonly BYTES_VAR_SORTED_CODEC_NAME_IDX = "VarDerefBytesIdx";
  static readonly BYTES_VAR_SORTED_CODEC_NAME_DAT = "VarDerefBytesDat";
  static readonly BYTES_VAR_SORTED_VERSION_START = 0;
  static readonly BYTES_VAR_SORTED_VERSION_CURRENT = Lucene40DocValuesFormat.BYTES_VAR_SORTED_VERSION_START;
}
