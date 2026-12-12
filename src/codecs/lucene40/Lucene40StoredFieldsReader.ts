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
// Port of org.apache.lucene.codecs.lucene40.Lucene40StoredFieldsReader (Lucene 5.2.1, backward-codecs).
//
// Deviations: stored long/double values are bigint/number; the constructor's try/finally closes the opened streams
// directly (Java calls close(), which has not yet assigned them all); RAM_BYTES_USED is the constant measured on a
// 64-bit JVM with compressed oops (shallowSizeOfInstance(Lucene40StoredFieldsReader.class)).

import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import { StoredFieldVisitorStatus, type StoredFieldVisitor } from "../../index/StoredFieldVisitor.js";
import { AlreadyClosedException } from "../../store/AlreadyClosedException.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { IOUtils } from "../../util/IOUtils.js";
import { Float, Double } from "../../util/JavaNumbers.js";
import { lassert } from "../../util/assertions.js";
import { CodecUtil } from "../CodecUtil.js";
import { StoredFieldsReader } from "../StoredFieldsReader.js";

/**
 * Reader for 4.0 stored fields
 * @deprecated only for reading 4.0 segments
 */
export class Lucene40StoredFieldsReader extends StoredFieldsReader {
  // NOTE: bit 0 is free here!  You can steal it!
  static readonly FIELD_IS_BINARY = 1 << 1;

  // the old bit 1 << 2 was compressed, is now left out

  private static readonly _NUMERIC_BIT_SHIFT = 3;
  static readonly FIELD_IS_NUMERIC_MASK = 0x07 << Lucene40StoredFieldsReader._NUMERIC_BIT_SHIFT;

  static readonly FIELD_IS_NUMERIC_INT = 1 << Lucene40StoredFieldsReader._NUMERIC_BIT_SHIFT;
  static readonly FIELD_IS_NUMERIC_LONG = 2 << Lucene40StoredFieldsReader._NUMERIC_BIT_SHIFT;
  static readonly FIELD_IS_NUMERIC_FLOAT = 3 << Lucene40StoredFieldsReader._NUMERIC_BIT_SHIFT;
  static readonly FIELD_IS_NUMERIC_DOUBLE = 4 << Lucene40StoredFieldsReader._NUMERIC_BIT_SHIFT;

  static readonly CODEC_NAME_IDX = "Lucene40StoredFieldsIndex";
  static readonly CODEC_NAME_DAT = "Lucene40StoredFieldsData";
  static readonly VERSION_START = 0;
  static readonly VERSION_CURRENT = Lucene40StoredFieldsReader.VERSION_START;
  static readonly HEADER_LENGTH_IDX = CodecUtil.headerLength(Lucene40StoredFieldsReader.CODEC_NAME_IDX);
  static readonly HEADER_LENGTH_DAT = CodecUtil.headerLength(Lucene40StoredFieldsReader.CODEC_NAME_DAT);

  /** Extension of stored fields file */
  static readonly FIELDS_EXTENSION = "fdt";

  /** Extension of stored fields index file */
  static readonly FIELDS_INDEX_EXTENSION = "fdx";

  // shallowSizeOfInstance(Lucene40StoredFieldsReader) on a 64-bit JVM with compressed oops
  private static readonly RAM_BYTES_USED = 40;

  private readonly fieldInfos: FieldInfos;
  private readonly fieldsStream: IndexInput;
  private readonly indexStream: IndexInput;
  private numTotalDocs: number;
  private _size: number;
  private closed = false;

  /** Used only by clone, or the sole (public) constructor: (d, si, fn, context). */
  constructor(fieldInfos: FieldInfos, numTotalDocs: number, size: number, fieldsStream: IndexInput, indexStream: IndexInput);
  constructor(d: Directory, si: SegmentInfo, fn: FieldInfos, context: IOContext);
  constructor(a: FieldInfos | Directory, b: number | SegmentInfo, c?: number | FieldInfos, d?: IndexInput | IOContext, e?: IndexInput) {
    super();
    const C = Lucene40StoredFieldsReader;
    if (typeof b === "number") {
      // clone
      this.fieldInfos = a as FieldInfos;
      this.numTotalDocs = b;
      this._size = c as number;
      this.fieldsStream = d as IndexInput;
      this.indexStream = e as IndexInput;
      return;
    }
    const dir = a as Directory;
    const si = b;
    const segment = si.name;
    let success = false;
    this.fieldInfos = c as FieldInfos;
    const context = d as IOContext;
    let fieldsStream: IndexInput | null = null;
    let indexStream: IndexInput | null = null;
    this.numTotalDocs = 0;
    this._size = 0;
    try {
      fieldsStream = dir.openInput(IndexFileNames.segmentFileName(segment, "", C.FIELDS_EXTENSION)!, context);
      this.fieldsStream = fieldsStream;
      const indexStreamFN = IndexFileNames.segmentFileName(segment, "", C.FIELDS_INDEX_EXTENSION)!;
      indexStream = dir.openInput(indexStreamFN, context);
      this.indexStream = indexStream;

      CodecUtil.checkHeader(indexStream, C.CODEC_NAME_IDX, C.VERSION_START, C.VERSION_CURRENT);
      CodecUtil.checkHeader(fieldsStream, C.CODEC_NAME_DAT, C.VERSION_START, C.VERSION_CURRENT);
      lassert(() => C.HEADER_LENGTH_DAT === fieldsStream!.getFilePointer());
      lassert(() => C.HEADER_LENGTH_IDX === indexStream!.getFilePointer());
      const indexSize = indexStream.length() - C.HEADER_LENGTH_IDX;
      this._size = Math.floor(indexSize / 8) | 0;
      // Verify two sources of "maxDoc" agree:
      if (this._size !== si.maxDoc()) {
        throw new CorruptIndexException("doc counts differ for segment " + segment + ": fieldsReader shows " + this._size + " but segmentInfo shows " + si.maxDoc(), indexStream);
      }
      this.numTotalDocs = Math.floor(indexSize / 8) | 0;
      success = true;
    } finally {
      // With lock-less commits, it's entirely possible (and fine) to hit a FileNotFound exception above. In this
      // case, we want to explicitly close any subset of things that were opened so that we don't have to wait for a
      // GC to do so.
      if (!success) {
        try {
          IOUtils.close(fieldsStream, indexStream);
        } catch {
          // ensure we throw our original exception
        }
      }
    }
  }

  /**
   * Returns a cloned FieldsReader that shares open IndexInputs with the original one.  It is the caller's job not to
   * close the original FieldsReader until all clones are called (eg, currently SegmentReader manages this logic).
   */
  clone(): Lucene40StoredFieldsReader {
    this.ensureOpen();
    return new Lucene40StoredFieldsReader(this.fieldInfos, this.numTotalDocs, this._size, this.fieldsStream.clone(), this.indexStream.clone());
  }

  /** @throws AlreadyClosedException if this FieldsReader is closed */
  private ensureOpen(): void {
    if (this.closed) {
      throw new AlreadyClosedException("this FieldsReader is closed");
    }
  }

  /** Closes the underlying {@link IndexInput} streams. This means that the Fields values will not be accessible. */
  close(): void {
    if (!this.closed) {
      IOUtils.close(this.fieldsStream, this.indexStream);
      this.closed = true;
    }
  }

  /** Returns number of documents. */
  size(): number {
    return this._size;
  }

  private seekIndex(docID: number): void {
    this.indexStream.seek(Lucene40StoredFieldsReader.HEADER_LENGTH_IDX + docID * 8);
  }

  visitDocument(n: number, visitor: StoredFieldVisitor): void {
    const C = Lucene40StoredFieldsReader;
    this.seekIndex(n);
    this.fieldsStream.seek(Number(this.indexStream.readLong()));

    const numFields = this.fieldsStream.readVInt();
    for (let fieldIDX = 0; fieldIDX < numFields; fieldIDX++) {
      const fieldNumber = this.fieldsStream.readVInt();
      const fieldInfo = this.fieldInfos.fieldInfo(fieldNumber);

      const bits = this.fieldsStream.readByte() & 0xff;
      lassert(
        () => bits <= (C.FIELD_IS_NUMERIC_MASK | C.FIELD_IS_BINARY),
        () => "bits=" + bits.toString(16),
      );

      switch (visitor.needsField(fieldInfo!)) {
        case StoredFieldVisitorStatus.YES:
          this.readField(visitor, fieldInfo!, bits);
          break;
        case StoredFieldVisitorStatus.NO:
          this.skipField(bits);
          break;
        case StoredFieldVisitorStatus.STOP:
          return;
      }
    }
  }

  private readField(visitor: StoredFieldVisitor, info: FieldInfo, bits: number): void {
    const C = Lucene40StoredFieldsReader;
    const numeric = bits & C.FIELD_IS_NUMERIC_MASK;
    if (numeric !== 0) {
      switch (numeric) {
        case C.FIELD_IS_NUMERIC_INT:
          visitor.intField(info, this.fieldsStream.readInt());
          return;
        case C.FIELD_IS_NUMERIC_LONG:
          visitor.longField(info, this.fieldsStream.readLong());
          return;
        case C.FIELD_IS_NUMERIC_FLOAT:
          visitor.floatField(info, Float.intBitsToFloat(this.fieldsStream.readInt()));
          return;
        case C.FIELD_IS_NUMERIC_DOUBLE:
          visitor.doubleField(info, Double.longBitsToDouble(this.fieldsStream.readLong()));
          return;
        default:
          throw new CorruptIndexException("Invalid numeric type: " + numeric.toString(16), this.fieldsStream);
      }
    } else {
      const length = this.fieldsStream.readVInt();
      const bytes = new Uint8Array(length);
      this.fieldsStream.readBytes(bytes, 0, length);
      if ((bits & C.FIELD_IS_BINARY) !== 0) {
        visitor.binaryField(info, bytes);
      } else {
        visitor.stringField(info, bytes);
      }
    }
  }

  private skipField(bits: number): void {
    const C = Lucene40StoredFieldsReader;
    const numeric = bits & C.FIELD_IS_NUMERIC_MASK;
    if (numeric !== 0) {
      switch (numeric) {
        case C.FIELD_IS_NUMERIC_INT:
        case C.FIELD_IS_NUMERIC_FLOAT:
          this.fieldsStream.readInt();
          return;
        case C.FIELD_IS_NUMERIC_LONG:
        case C.FIELD_IS_NUMERIC_DOUBLE:
          this.fieldsStream.readLong();
          return;
        default:
          throw new CorruptIndexException("Invalid numeric type: " + numeric.toString(16), this.fieldsStream);
      }
    } else {
      const length = this.fieldsStream.readVInt();
      this.fieldsStream.seek(this.fieldsStream.getFilePointer() + length);
    }
  }

  ramBytesUsed(): number {
    return Lucene40StoredFieldsReader.RAM_BYTES_USED;
  }

  getChildResources(): readonly Accountable[] {
    return [];
  }

  checkIntegrity(): void {}

  override toString(): string {
    return "Lucene40StoredFieldsReader";
  }
}

