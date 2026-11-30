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

// Port of org.apache.lucene.codecs.lucene50.Lucene50StoredFieldsFormat (Lucene 5.2.1) -- READ SIDE.
//
// Mode is a numeric TS enum (BEST_SPEED, BEST_COMPRESSION); Mode.valueOf(name) is {@link Lucene50StoredFieldsFormat.modeValueOf}.
// fieldsWriter(...) is the write path and is not ported yet.

import { AssertionError, IllegalArgumentException, IllegalStateException, NullPointerException } from "../../errors.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import { CompressingStoredFieldsFormat } from "../compressing/CompressingStoredFieldsFormat.js";
import { CompressionMode } from "../compressing/CompressionMode.js";
import { StoredFieldsFormat } from "../StoredFieldsFormat.js";
import type { StoredFieldsReader } from "../StoredFieldsReader.js";

/** Trade off between speed and compression ratio. */
export enum Lucene50StoredFieldsFormatMode {
  /** Trade compression ratio for retrieval speed. */
  BEST_SPEED,
  /** Trade retrieval speed for compression ratio. */
  BEST_COMPRESSION,
}

/**
 * Lucene 5.0 stored fields format. Stored fields are compressed by chunks (LZ4 for BEST_SPEED, DEFLATE for
 * BEST_COMPRESSION).
 */
export class Lucene50StoredFieldsFormat extends StoredFieldsFormat {
  /** Configuration option for stored fields. */
  static readonly Mode = Lucene50StoredFieldsFormatMode;

  /** Attribute key for compression mode. */
  static readonly MODE_KEY = "Lucene50StoredFieldsFormat.mode";

  readonly mode: Lucene50StoredFieldsFormatMode;

  /** Stored fields format with default options */
  constructor(mode: Lucene50StoredFieldsFormatMode = Lucene50StoredFieldsFormatMode.BEST_SPEED) {
    super();
    if (mode === null || mode === undefined) throw new NullPointerException();
    this.mode = mode;
  }

  /** Mode.valueOf(String) */
  static modeValueOf(name: string): Lucene50StoredFieldsFormatMode {
    if (name === "BEST_SPEED") return Lucene50StoredFieldsFormatMode.BEST_SPEED;
    if (name === "BEST_COMPRESSION") return Lucene50StoredFieldsFormatMode.BEST_COMPRESSION;
    throw new IllegalArgumentException(
      "No enum constant org.apache.lucene.codecs.lucene50.Lucene50StoredFieldsFormat.Mode." + name,
    );
  }

  fieldsReader(directory: Directory, si: SegmentInfo, fn: FieldInfos, context: IOContext): StoredFieldsReader {
    const value = si.getAttribute(Lucene50StoredFieldsFormat.MODE_KEY);
    if (value === null) {
      throw new IllegalStateException("missing value for " + Lucene50StoredFieldsFormat.MODE_KEY + " for segment: " + si.name);
    }
    const mode = Lucene50StoredFieldsFormat.modeValueOf(value);
    return this.impl(mode).fieldsReader(directory, si, fn, context);
  }

  /** @internal package-private in Java */
  impl(mode: Lucene50StoredFieldsFormatMode): CompressingStoredFieldsFormat {
    switch (mode) {
      case Lucene50StoredFieldsFormatMode.BEST_SPEED:
        return new CompressingStoredFieldsFormat("Lucene50StoredFieldsFast", CompressionMode.FAST, 1 << 14, 128, 1024);
      case Lucene50StoredFieldsFormatMode.BEST_COMPRESSION:
        return new CompressingStoredFieldsFormat("Lucene50StoredFieldsHigh", CompressionMode.HIGH_COMPRESSION, 61440, 512, 1024);
      default:
        throw new AssertionError();
    }
  }
}
