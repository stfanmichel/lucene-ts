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

// Port of org.apache.lucene.codecs.lucene49.Lucene49NormsProducer (Lucene 5.2.1 backward-codecs).
// Deviations: single-threaded (no synchronized / Atomic*); JVM-measured shallowSizeOfInstance = 48.

import { AssertionError } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { DocValues } from "../../index/DocValues.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { NumericDocValues } from "../../index/NumericDocValues.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { IOUtils } from "../../util/IOUtils.js";
import { RamUsageEstimator } from "../../util/RamUsageEstimator.js";
import { BlockPackedReader } from "../../util/packed/BlockPackedReader.js";
import { PackedInts, PackedIntsFormat } from "../../util/packed/PackedInts.js";
import { CodecUtil } from "../CodecUtil.js";
import { NormsProducer } from "../NormsProducer.js";
import { UndeadNormsProducer } from "../UndeadNormsProducer.js";
import { Lucene49NormsFormat } from "./Lucene49NormsFormat.js";

class NormsEntry {
  format = 0;
  offset = 0n;
}

const signedByte = (b: number): number => (b << 24) >> 24;

/**
 * Reader for 4.9 norms
 * @deprecated only for reading 4.9/4.10 indexes
 */
export class Lucene49NormsProducer extends NormsProducer {
  static readonly DELTA_COMPRESSED = 0;
  static readonly TABLE_COMPRESSED = 1;
  static readonly CONST_COMPRESSED = 2;
  static readonly UNCOMPRESSED = 3;
  static readonly BLOCK_SIZE = 16384;

  // metadata maps (just file pointers and minimal stuff)
  private readonly norms = new Map<string, NormsEntry>();
  private readonly data: IndexInput;

  // ram instances we have already loaded
  private readonly instances = new Map<string, NumericDocValues>();
  private readonly instancesInfo = new Map<string, Accountable>();

  private readonly maxDoc: number;
  private ramBytesUsed_: number;
  private activeCount = 0;

  private readonly merging: boolean;

  // clone for merge: when merging we don't do any instances.put()s
  constructor(original: Lucene49NormsProducer);
  constructor(state: SegmentReadState, dataCodec: string, dataExtension: string, metaCodec: string, metaExtension: string);
  constructor(a: Lucene49NormsProducer | SegmentReadState, dataCodec?: string, dataExtension?: string, metaCodec?: string, metaExtension?: string) {
    super();
    if (a instanceof Lucene49NormsProducer) {
      const original = a;
      for (const [k, v] of original.norms) this.norms.set(k, v);
      this.data = original.data.clone();
      for (const [k, v] of original.instances) this.instances.set(k, v);
      for (const [k, v] of original.instancesInfo) this.instancesInfo.set(k, v);
      this.maxDoc = original.maxDoc;
      this.ramBytesUsed_ = original.ramBytesUsed_;
      this.activeCount = original.activeCount;
      this.merging = true;
      return;
    }
    const state = a;
    this.maxDoc = state.segmentInfo.maxDoc();
    this.merging = false;
    const metaName = IndexFileNames.segmentFileName(state.segmentInfo.name, state.segmentSuffix, metaExtension!);
    this.ramBytesUsed_ = 48; // RamUsageEstimator.shallowSizeOfInstance(getClass()) measured on the JVM
    let version = -1;

    // read in the entries from the metadata file.
    const in_ = state.directory.openChecksumInput(metaName, state.context);
    try {
      let priorE: unknown = null;
      try {
        version = CodecUtil.checkHeader(in_, metaCodec!, Lucene49NormsFormat.VERSION_START, Lucene49NormsFormat.VERSION_CURRENT);
        this.readFields(in_, state.fieldInfos);
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(in_, priorE);
      }
    } finally {
      in_.close();
    }

    const dataName = IndexFileNames.segmentFileName(state.segmentInfo.name, state.segmentSuffix, dataExtension!);
    this.data = state.directory.openInput(dataName, state.context);
    let success = false;
    try {
      const version2 = CodecUtil.checkHeader(this.data, dataCodec!, Lucene49NormsFormat.VERSION_START, Lucene49NormsFormat.VERSION_CURRENT);
      if (version !== version2) {
        throw new CorruptIndexException("Format versions mismatch: meta=" + version + ",data=" + version2, this.data);
      }

      // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least verify
      // proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap and can
      // detect some forms of corruption such as file truncation.
      CodecUtil.retrieveChecksum(this.data);

      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(this.data);
      }
    }
  }

  private readFields(meta: IndexInput, infos: FieldInfos): void {
    const C = Lucene49NormsProducer;
    let fieldNumber = meta.readVInt();
    while (fieldNumber !== -1) {
      const info = infos.fieldInfo(fieldNumber);
      if (info === null) {
        throw new CorruptIndexException("Invalid field number: " + fieldNumber, meta);
      } else if (!info.hasNorms()) {
        throw new CorruptIndexException("Invalid field: " + info.name, meta);
      }
      const entry = new NormsEntry();
      entry.format = signedByte(meta.readByte());
      entry.offset = meta.readLong();
      switch (entry.format) {
        case C.CONST_COMPRESSED:
        case C.UNCOMPRESSED:
        case C.TABLE_COMPRESSED:
        case C.DELTA_COMPRESSED:
          break;
        default:
          throw new CorruptIndexException("Unknown format: " + entry.format, meta);
      }
      this.norms.set(info.name, entry);
      fieldNumber = meta.readVInt();
    }
  }

  getNorms(field: FieldInfo): NumericDocValues {
    if (UndeadNormsProducer.isUndead(field)) {
      // Bring undead norms back to life; this is set in Lucene46FieldInfosFormat, to emulate pre-5.0 undead norms
      return DocValues.emptyNumeric();
    }
    let instance = this.instances.get(field.name);
    if (instance === undefined) {
      instance = this.loadNorms(field);
      if (!this.merging) {
        this.instances.set(field.name, instance);
        this.activeCount++;
      }
    }
    return instance;
  }

  ramBytesUsed(): number {
    return this.ramBytesUsed_;
  }

  getChildResources(): readonly Accountable[] {
    return Accountables.namedAccountables("field", this.instancesInfo);
  }

  checkIntegrity(): void {
    CodecUtil.checksumEntireFile(this.data);
  }

  private loadNorms(field: FieldInfo): NumericDocValues {
    const C = Lucene49NormsProducer;
    const entry = this.norms.get(field.name)!;
    const data = this.data;
    const maxDoc = this.maxDoc;
    switch (entry.format) {
      case C.CONST_COMPRESSED: {
        if (!this.merging) {
          this.instancesInfo.set(field.name, Accountables.namedAccountable("constant", 8));
          this.ramBytesUsed_ += 8;
        }
        const v = entry.offset;
        return new (class extends NumericDocValues {
          constructor() {
            super();
          }
          get(_docID: number): bigint {
            return v;
          }
        })();
      }
      case C.UNCOMPRESSED: {
        data.seek(Number(entry.offset));
        const bytes = new Uint8Array(maxDoc);
        data.readBytes(bytes, 0, bytes.length);
        if (!this.merging) {
          this.ramBytesUsed_ += RamUsageEstimator.sizeOf(bytes);
          this.instancesInfo.set(field.name, Accountables.namedAccountable("byte array", maxDoc));
        }
        return new (class extends NumericDocValues {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            return BigInt(signedByte(bytes[docID]!));
          }
        })();
      }
      case C.DELTA_COMPRESSED: {
        data.seek(Number(entry.offset));
        const packedIntsVersion = data.readVInt();
        const blockSize = data.readVInt();
        const reader = new BlockPackedReader(data, packedIntsVersion, blockSize, maxDoc, false);
        if (!this.merging) {
          this.ramBytesUsed_ += reader.ramBytesUsed();
          this.instancesInfo.set(field.name, Accountables.namedAccountable("delta compressed", reader));
        }
        return reader as unknown as NumericDocValues;
      }
      case C.TABLE_COMPRESSED: {
        data.seek(Number(entry.offset));
        const packedVersion = data.readVInt();
        const size = data.readVInt();
        if (size > 256) {
          throw new CorruptIndexException("TABLE_COMPRESSED cannot have more than 256 distinct values, got=" + size, data);
        }
        const decode = new BigInt64Array(size);
        for (let i = 0; i < decode.length; i++) {
          decode[i] = data.readLong();
        }
        const formatID = data.readVInt();
        const bitsPerValue = data.readVInt();
        const ordsReader = PackedInts.getReaderNoHeader(data, PackedIntsFormat.byId(formatID), packedVersion, maxDoc, bitsPerValue);
        if (!this.merging) {
          this.ramBytesUsed_ += RamUsageEstimator.sizeOf(decode) + ordsReader.ramBytesUsed();
          this.instancesInfo.set(field.name, Accountables.namedAccountable("table compressed", ordsReader));
        }
        return new (class extends NumericDocValues {
          constructor() {
            super();
          }
          get(docID: number): bigint {
            return decode[Number(ordsReader.get(docID))]!;
          }
        })();
      }
      default:
        throw new AssertionError();
    }
  }

  close(): void {
    this.data.close();
  }

  override getMergeInstance(): NormsProducer {
    return new Lucene49NormsProducer(this);
  }

  override toString(): string {
    return "Lucene49NormsProducer(fields=" + this.norms.size + ",active=" + this.activeCount + ")";
  }
}
