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

// Port of the constants of org.apache.lucene.codecs.compressing.CompressingTermVectorsWriter (Lucene 5.2.1).
// The writer itself belongs to the write path (not ported yet); the reader needs the format constants.

import { PackedInts } from "../../util/packed/PackedInts.js";

/** {@link TermVectorsWriter} impl for CompressingTermVectorsFormat (constants shared with the reader). */
export class CompressingTermVectorsWriter {
  private constructor() {}

  static readonly MAX_DOCUMENTS_PER_CHUNK = 128;

  static readonly VECTORS_EXTENSION = "tvd";
  static readonly VECTORS_INDEX_EXTENSION = "tvx";

  static readonly CODEC_SFX_IDX = "Index";
  static readonly CODEC_SFX_DAT = "Data";

  static readonly VERSION_START = 0;
  static readonly VERSION_CHUNK_STATS = 1;
  static readonly VERSION_CURRENT = CompressingTermVectorsWriter.VERSION_CHUNK_STATS;

  static readonly PACKED_BLOCK_SIZE = 64;

  static readonly POSITIONS = 0x01;
  static readonly OFFSETS = 0x02;
  static readonly PAYLOADS = 0x04;
  static readonly FLAGS_BITS = PackedInts.bitsRequired(
    BigInt(CompressingTermVectorsWriter.POSITIONS | CompressingTermVectorsWriter.OFFSETS | CompressingTermVectorsWriter.PAYLOADS),
  );
}
