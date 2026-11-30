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

// Port of org.apache.lucene.codecs.compressing.CompressingStoredFieldsWriter (Lucene 5.2.1) -- CONSTANTS ONLY.
//
// The writer itself belongs to the write path (not ported yet); the reader needs the format constants.

import { PackedInts } from "../../util/packed/PackedInts.js";

/** {@link StoredFieldsWriter} impl for CompressingStoredFieldsFormat (constants shared with the reader). */
export class CompressingStoredFieldsWriter {
  /** Extension of stored fields file */
  static readonly FIELDS_EXTENSION = "fdt";
  /** Extension of stored fields index file */
  static readonly FIELDS_INDEX_EXTENSION = "fdx";

  static readonly STRING = 0x00;
  static readonly BYTE_ARR = 0x01;
  static readonly NUMERIC_INT = 0x02;
  static readonly NUMERIC_FLOAT = 0x03;
  static readonly NUMERIC_LONG = 0x04;
  static readonly NUMERIC_DOUBLE = 0x05;

  static readonly TYPE_BITS = PackedInts.bitsRequired(BigInt(CompressingStoredFieldsWriter.NUMERIC_DOUBLE));
  static readonly TYPE_MASK = Number(PackedInts.maxValue(CompressingStoredFieldsWriter.TYPE_BITS));

  static readonly CODEC_SFX_IDX = "Index";
  static readonly CODEC_SFX_DAT = "Data";

  static readonly VERSION_START = 0;
  static readonly VERSION_CHUNK_STATS = 1;
  static readonly VERSION_CURRENT = CompressingStoredFieldsWriter.VERSION_CHUNK_STATS;

  // Timestamps encoding (see CompressingStoredFieldsWriter.writeTLong)
  static readonly SECOND = 1000n;
  static readonly HOUR = 60n * 60n * CompressingStoredFieldsWriter.SECOND;
  static readonly DAY = 24n * CompressingStoredFieldsWriter.HOUR;
  static readonly SECOND_ENCODING = 0x40;
  static readonly HOUR_ENCODING = 0x80;
  static readonly DAY_ENCODING = 0xc0;
}
