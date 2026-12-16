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

// Port of org.apache.lucene.codecs.lucene40.Lucene40DocValuesReader (Lucene 5.2.1 backward-codecs).
// Deviations: single-threaded (no synchronized / AtomicLong); Java long values are bigints, offsets/counts/ordinals are
// numbers; the base RAM accounting is RamUsageEstimator.shallowSizeOf(getClass()) = the shallow size of the
// java.lang.Class object (JVM-measured: 64), not of the reader instance.

import { AssertionError, IllegalStateException } from "../../errors.js";
import { BinaryDocValues } from "../../index/BinaryDocValues.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { NumericDocValues } from "../../index/NumericDocValues.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { SortedDocValues } from "../../index/SortedDocValues.js";
import type { SortedNumericDocValues } from "../../index/SortedNumericDocValues.js";
import type { SortedSetDocValues } from "../../index/SortedSetDocValues.js";
import type { Directory } from "../../store/Directory.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { Bits } from "../../util/Bits.js";
import { BytesRef } from "../../util/BytesRef.js";
import { IOUtils } from "../../util/IOUtils.js";
import { PagedBytes } from "../../util/PagedBytes.js";
import { RamUsageEstimator } from "../../util/RamUsageEstimator.js";
import { PackedInts } from "../../util/packed/PackedInts.js";
import { CodecUtil } from "../CodecUtil.js";
import { DocValuesProducer } from "../DocValuesProducer.js";
import { Lucene40CompoundReader } from "./Lucene40CompoundReader.js";
import { LegacyDocValuesType } from "./Lucene40FieldInfosFormat.js";
import { Lucene40DocValuesFormat as F } from "./Lucene40DocValuesFormat.js";

const SEGMENT_SUFFIX = "dv";
const signedByte = (b: number): number => (b << 24) >> 24;

/** Java: LegacyDocValuesType.valueOf(field.getAttribute(legacyKey)) */
function legacyType(field: FieldInfo, legacyKey: string): LegacyDocValuesType {
  const name = field.getAttribute(legacyKey);
  if (name === null) {
    throw new TypeError("Cannot invoke \"String.length()\" because \"name\" is null");
  }
  const v = (LegacyDocValuesType as unknown as Record<string, number | undefined>)[name];
  if (typeof v !== "number") {
    throw new Error("No enum constant org.apache.lucene.codecs.lucene40.Lucene40FieldInfosFormat.LegacyDocValuesType." + name);
  }
  return v as LegacyDocValuesType;
}

/**
 * Reads the 4.0 format of norms/docvalues
 * @deprecated Only for reading old 4.0 and 4.1 segments
 */
export class Lucene40DocValuesReader extends DocValuesProducer {
  private readonly dir: Directory;
  private readonly state: SegmentReadState;
  private readonly legacyKey: string;

  // ram instances we have already loaded
  private readonly numericInstances = new Map<string, NumericDocValues>();
  private readonly binaryInstances = new Map<string, BinaryDocValues>();
  private readonly sortedInstances = new Map<string, SortedDocValues>();

  private readonly instanceInfo = new Map<string, Accountable>();

  private ramBytesUsed_: number;

  private readonly merging: boolean;

  // clone for merge: when merging we don't do any instances.put()s
  constructor(original: Lucene40DocValuesReader);
  constructor(state: SegmentReadState, filename: string, legacyKey: string);
  constructor(a: Lucene40DocValuesReader | SegmentReadState, filename?: string, legacyKey?: string) {
    super();
    if (a instanceof Lucene40DocValuesReader) {
      const original = a;
      this.dir = original.dir;
      this.state = original.state;
      this.legacyKey = original.legacyKey;
      for (const [k, v] of original.numericInstances) this.numericInstances.set(k, v);
      for (const [k, v] of original.binaryInstances) this.binaryInstances.set(k, v);
      for (const [k, v] of original.sortedInstances) this.sortedInstances.set(k, v);
      for (const [k, v] of original.instanceInfo) this.instanceInfo.set(k, v);
      this.ramBytesUsed_ = original.ramBytesUsed_;
      this.merging = true;
      return;
    }
    this.state = a;
    this.legacyKey = legacyKey!;
    this.dir = new Lucene40CompoundReader(a.directory, filename!, a.context);
    this.ramBytesUsed_ = 64; // RamUsageEstimator.shallowSizeOf(getClass()): size of the Class object, measured on the JVM
    this.merging = false;
  }

  private fieldFile(field: FieldInfo, ext: string): string {
    return IndexFileNames.segmentFileName(this.state.segmentInfo.name + "_" + String(field.number), SEGMENT_SUFFIX, ext)!;
  }

  getNumeric(field: FieldInfo): NumericDocValues {
    let instance = this.numericInstances.get(field.name);
    if (instance === undefined) {
      const fileName = this.fieldFile(field, "dat");
      const input = this.dir.openInput(fileName, this.state.context);
      let success = false;
      try {
        switch (legacyType(field, this.legacyKey)) {
          case LegacyDocValuesType.VAR_INTS:
            instance = this.loadVarIntsField(field, input);
            break;
          case LegacyDocValuesType.FIXED_INTS_8:
            instance = this.loadByteField(field, input);
            break;
          case LegacyDocValuesType.FIXED_INTS_16:
            instance = this.loadShortField(field, input);
            break;
          case LegacyDocValuesType.FIXED_INTS_32:
            instance = this.loadIntField(field, input);
            break;
          case LegacyDocValuesType.FIXED_INTS_64:
            instance = this.loadLongField(field, input);
            break;
          case LegacyDocValuesType.FLOAT_32:
            instance = this.loadFloatField(field, input);
            break;
          case LegacyDocValuesType.FLOAT_64:
            instance = this.loadDoubleField(field, input);
            break;
          default:
            throw new AssertionError();
        }
        CodecUtil.checkEOF(input);
        success = true;
      } finally {
        if (success) {
          IOUtils.close(input);
        } else {
          IOUtils.closeWhileHandlingException(input);
        }
      }
      if (!this.merging) {
        this.numericInstances.set(field.name, instance);
      }
    }
    return instance;
  }

  private account(field: FieldInfo, desc: string, bytesUsed: number): void {
    if (!this.merging) {
      this.instanceInfo.set(field.name, Accountables.namedAccountable(desc, bytesUsed));
      this.ramBytesUsed_ += bytesUsed;
    }
  }

  private loadVarIntsField(field: FieldInfo, input: IndexInput): NumericDocValues {
    CodecUtil.checkHeader(input, F.VAR_INTS_CODEC_NAME, F.VAR_INTS_VERSION_START, F.VAR_INTS_VERSION_CURRENT);
    const header = signedByte(input.readByte());
    if (header === F.VAR_INTS_FIXED_64) {
      const maxDoc = this.state.segmentInfo.maxDoc();
      const values = new BigInt64Array(maxDoc);
      for (let i = 0; i < values.length; i++) {
        values[i] = input.readLong();
      }
      this.account(field, "long array", RamUsageEstimator.sizeOf(values));
      return new (class extends NumericDocValues {
        constructor() {
          super();
        }
        get(docID: number): bigint {
          return values[docID]!;
        }
      })();
    } else if (header === F.VAR_INTS_PACKED) {
      const minValue = input.readLong();
      const defaultValue = input.readLong();
      const reader = PackedInts.getReader(input);
      if (!this.merging) {
        this.instanceInfo.set(field.name, reader);
        this.ramBytesUsed_ += reader.ramBytesUsed();
      }
      return new (class extends NumericDocValues {
        constructor() {
          super();
        }
        get(docID: number): bigint {
          const value = reader.get(docID);
          if (value === defaultValue) {
            return 0n;
          } else {
            return BigInt.asIntN(64, minValue + value);
          }
        }
      })();
    } else {
      throw new CorruptIndexException("invalid VAR_INTS header byte: " + header, input);
    }
  }

  private loadFixed(
    field: FieldInfo,
    input: IndexInput,
    codec: string,
    start: number,
    current: number,
    size: number,
    desc: string,
    read: (maxDoc: number) => { bytes: number; get: (i: number) => bigint },
  ): NumericDocValues {
    CodecUtil.checkHeader(input, codec, start, current);
    const valueSize = input.readInt();
    if (valueSize !== size) {
      throw new CorruptIndexException("invalid valueSize: " + valueSize, input);
    }
    const maxDoc = this.state.segmentInfo.maxDoc();
    const r = read(maxDoc);
    this.account(field, desc, r.bytes);
    const get = r.get;
    return new (class extends NumericDocValues {
      constructor() {
        super();
      }
      get(docID: number): bigint {
        return get(docID);
      }
    })();
  }

  private loadByteField(field: FieldInfo, input: IndexInput): NumericDocValues {
    return this.loadFixed(field, input, F.INTS_CODEC_NAME, F.INTS_VERSION_START, F.INTS_VERSION_CURRENT, 1, "byte array", (maxDoc) => {
      const values = new Uint8Array(maxDoc);
      input.readBytes(values, 0, values.length);
      return { bytes: RamUsageEstimator.sizeOf(values), get: (i) => BigInt(signedByte(values[i]!)) };
    });
  }

  private loadShortField(field: FieldInfo, input: IndexInput): NumericDocValues {
    return this.loadFixed(field, input, F.INTS_CODEC_NAME, F.INTS_VERSION_START, F.INTS_VERSION_CURRENT, 2, "short array", (maxDoc) => {
      const values = new Int16Array(maxDoc);
      for (let i = 0; i < values.length; i++) {
        values[i] = input.readShort();
      }
      return { bytes: RamUsageEstimator.sizeOf(values), get: (i) => BigInt(values[i]!) };
    });
  }

  private loadIntField(field: FieldInfo, input: IndexInput): NumericDocValues {
    return this.loadFixed(field, input, F.INTS_CODEC_NAME, F.INTS_VERSION_START, F.INTS_VERSION_CURRENT, 4, "int array", (maxDoc) => {
      const values = new Int32Array(maxDoc);
      for (let i = 0; i < values.length; i++) {
        values[i] = input.readInt();
      }
      return { bytes: RamUsageEstimator.sizeOf(values), get: (i) => BigInt(values[i]!) };
    });
  }

  private loadLongField(field: FieldInfo, input: IndexInput): NumericDocValues {
    return this.loadFixed(field, input, F.INTS_CODEC_NAME, F.INTS_VERSION_START, F.INTS_VERSION_CURRENT, 8, "long array", (maxDoc) => {
      const values = new BigInt64Array(maxDoc);
      for (let i = 0; i < values.length; i++) {
        values[i] = input.readLong();
      }
      return { bytes: RamUsageEstimator.sizeOf(values), get: (i) => values[i]! };
    });
  }

  private loadFloatField(field: FieldInfo, input: IndexInput): NumericDocValues {
    return this.loadFixed(field, input, F.FLOATS_CODEC_NAME, F.FLOATS_VERSION_START, F.FLOATS_VERSION_CURRENT, 4, "float array", (maxDoc) => {
      const values = new Int32Array(maxDoc);
      for (let i = 0; i < values.length; i++) {
        values[i] = input.readInt();
      }
      return { bytes: RamUsageEstimator.sizeOf(values), get: (i) => BigInt(values[i]!) };
    });
  }

  private loadDoubleField(field: FieldInfo, input: IndexInput): NumericDocValues {
    return this.loadFixed(field, input, F.FLOATS_CODEC_NAME, F.FLOATS_VERSION_START, F.FLOATS_VERSION_CURRENT, 8, "double array", (maxDoc) => {
      const values = new BigInt64Array(maxDoc);
      for (let i = 0; i < values.length; i++) {
        values[i] = input.readLong();
      }
      return { bytes: RamUsageEstimator.sizeOf(values), get: (i) => values[i]! };
    });
  }

  getBinary(field: FieldInfo): BinaryDocValues {
    let instance = this.binaryInstances.get(field.name);
    if (instance === undefined) {
      switch (legacyType(field, this.legacyKey)) {
        case LegacyDocValuesType.BYTES_FIXED_STRAIGHT:
          instance = this.loadBytesFixedStraight(field);
          break;
        case LegacyDocValuesType.BYTES_VAR_STRAIGHT:
          instance = this.loadBytesVarStraight(field);
          break;
        case LegacyDocValuesType.BYTES_FIXED_DEREF:
          instance = this.loadBytesFixedDeref(field);
          break;
        case LegacyDocValuesType.BYTES_VAR_DEREF:
          instance = this.loadBytesVarDeref(field);
          break;
        default:
          throw new AssertionError();
      }
      if (!this.merging) {
        this.binaryInstances.set(field.name, instance);
      }
    }
    return instance;
  }

  private loadBytesFixedStraight(field: FieldInfo): BinaryDocValues {
    const fileName = this.fieldFile(field, "dat");
    const input = this.dir.openInput(fileName, this.state.context);
    let success = false;
    try {
      CodecUtil.checkHeader(input, F.BYTES_FIXED_STRAIGHT_CODEC_NAME, F.BYTES_FIXED_STRAIGHT_VERSION_START, F.BYTES_FIXED_STRAIGHT_VERSION_CURRENT);
      const fixedLength = input.readInt();
      const bytes = new PagedBytes(16);
      bytes.copy(input, fixedLength * this.state.segmentInfo.maxDoc());
      const bytesReader = bytes.freeze(true);
      CodecUtil.checkEOF(input);
      success = true;
      if (!this.merging) {
        this.ramBytesUsed_ += bytesReader.ramBytesUsed();
        this.instanceInfo.set(field.name, bytesReader);
      }
      return new (class extends BinaryDocValues {
        constructor() {
          super();
        }
        get(docID: number): BytesRef {
          const term = new BytesRef();
          bytesReader.fillSlice(term, fixedLength * docID, fixedLength);
          return term;
        }
      })();
    } finally {
      if (success) {
        IOUtils.close(input);
      } else {
        IOUtils.closeWhileHandlingException(input);
      }
    }
  }

  private loadBytesVarStraight(field: FieldInfo): BinaryDocValues {
    const dataName = this.fieldFile(field, "dat");
    const indexName = this.fieldFile(field, "idx");
    let data: IndexInput | null = null;
    let index: IndexInput | null = null;
    let success = false;
    try {
      data = this.dir.openInput(dataName, this.state.context);
      CodecUtil.checkHeader(data, F.BYTES_VAR_STRAIGHT_CODEC_NAME_DAT, F.BYTES_VAR_STRAIGHT_VERSION_START, F.BYTES_VAR_STRAIGHT_VERSION_CURRENT);
      index = this.dir.openInput(indexName, this.state.context);
      CodecUtil.checkHeader(index, F.BYTES_VAR_STRAIGHT_CODEC_NAME_IDX, F.BYTES_VAR_STRAIGHT_VERSION_START, F.BYTES_VAR_STRAIGHT_VERSION_CURRENT);
      const totalBytes = Number(index.readVLong());
      const bytes = new PagedBytes(16);
      bytes.copy(data, totalBytes);
      const bytesReader = bytes.freeze(true);
      const reader = PackedInts.getReader(index);
      CodecUtil.checkEOF(data);
      CodecUtil.checkEOF(index);
      success = true;
      const bytesUsed = bytesReader.ramBytesUsed() + reader.ramBytesUsed();
      this.account(field, "variable straight", bytesUsed);
      return new (class extends BinaryDocValues {
        constructor() {
          super();
        }
        get(docID: number): BytesRef {
          const term = new BytesRef();
          const startAddress = Number(reader.get(docID));
          const endAddress = Number(reader.get(docID + 1));
          bytesReader.fillSlice(term, startAddress, endAddress - startAddress);
          return term;
        }
      })();
    } finally {
      if (success) {
        IOUtils.close(data, index);
      } else {
        IOUtils.closeWhileHandlingException(data, index);
      }
    }
  }

  private loadBytesFixedDeref(field: FieldInfo): BinaryDocValues {
    const dataName = this.fieldFile(field, "dat");
    const indexName = this.fieldFile(field, "idx");
    let data: IndexInput | null = null;
    let index: IndexInput | null = null;
    let success = false;
    try {
      data = this.dir.openInput(dataName, this.state.context);
      CodecUtil.checkHeader(data, F.BYTES_FIXED_DEREF_CODEC_NAME_DAT, F.BYTES_FIXED_DEREF_VERSION_START, F.BYTES_FIXED_DEREF_VERSION_CURRENT);
      index = this.dir.openInput(indexName, this.state.context);
      CodecUtil.checkHeader(index, F.BYTES_FIXED_DEREF_CODEC_NAME_IDX, F.BYTES_FIXED_DEREF_VERSION_START, F.BYTES_FIXED_DEREF_VERSION_CURRENT);

      const fixedLength = data.readInt();
      const valueCount = index.readInt();
      const bytes = new PagedBytes(16);
      bytes.copy(data, fixedLength * valueCount);
      const bytesReader = bytes.freeze(true);
      const reader = PackedInts.getReader(index);
      CodecUtil.checkEOF(data);
      CodecUtil.checkEOF(index);
      const bytesUsed = bytesReader.ramBytesUsed() + reader.ramBytesUsed();
      this.account(field, "fixed deref", bytesUsed);
      success = true;
      return new (class extends BinaryDocValues {
        constructor() {
          super();
        }
        get(docID: number): BytesRef {
          const term = new BytesRef();
          const offset = fixedLength * Number(reader.get(docID));
          bytesReader.fillSlice(term, offset, fixedLength);
          return term;
        }
      })();
    } finally {
      if (success) {
        IOUtils.close(data, index);
      } else {
        IOUtils.closeWhileHandlingException(data, index);
      }
    }
  }

  private loadBytesVarDeref(field: FieldInfo): BinaryDocValues {
    const dataName = this.fieldFile(field, "dat");
    const indexName = this.fieldFile(field, "idx");
    let data: IndexInput | null = null;
    let index: IndexInput | null = null;
    let success = false;
    try {
      data = this.dir.openInput(dataName, this.state.context);
      CodecUtil.checkHeader(data, F.BYTES_VAR_DEREF_CODEC_NAME_DAT, F.BYTES_VAR_DEREF_VERSION_START, F.BYTES_VAR_DEREF_VERSION_CURRENT);
      index = this.dir.openInput(indexName, this.state.context);
      CodecUtil.checkHeader(index, F.BYTES_VAR_DEREF_CODEC_NAME_IDX, F.BYTES_VAR_DEREF_VERSION_START, F.BYTES_VAR_DEREF_VERSION_CURRENT);

      const totalBytes = Number(index.readLong());
      const bytes = new PagedBytes(16);
      bytes.copy(data, totalBytes);
      const bytesReader = bytes.freeze(true);
      const reader = PackedInts.getReader(index);
      CodecUtil.checkEOF(data);
      CodecUtil.checkEOF(index);
      const bytesUsed = bytesReader.ramBytesUsed() + reader.ramBytesUsed();
      this.account(field, "variable deref", bytesUsed);
      success = true;
      return new (class extends BinaryDocValues {
        constructor() {
          super();
        }
        get(docID: number): BytesRef {
          const term = new BytesRef();
          const startAddress = Number(reader.get(docID));
          const lengthBytes = new BytesRef();
          bytesReader.fillSlice(lengthBytes, startAddress, 1);
          // Java: byte code (signed); only the sign bit (code & 128) and the value bits matter
          const code = lengthBytes.bytes[lengthBytes.offset]!;
          if ((code & 128) === 0) {
            // length is 1 byte
            bytesReader.fillSlice(term, startAddress + 1, code);
          } else {
            bytesReader.fillSlice(lengthBytes, startAddress + 1, 1);
            const length = ((code & 0x7f) << 8) | (lengthBytes.bytes[lengthBytes.offset]! & 0xff);
            bytesReader.fillSlice(term, startAddress + 2, length);
          }
          return term;
        }
      })();
    } finally {
      if (success) {
        IOUtils.close(data, index);
      } else {
        IOUtils.closeWhileHandlingException(data, index);
      }
    }
  }

  getSorted(field: FieldInfo): SortedDocValues {
    let instance = this.sortedInstances.get(field.name);
    if (instance === undefined) {
      const dataName = this.fieldFile(field, "dat");
      const indexName = this.fieldFile(field, "idx");
      let data: IndexInput | null = null;
      let index: IndexInput | null = null;
      let success = false;
      try {
        data = this.dir.openInput(dataName, this.state.context);
        index = this.dir.openInput(indexName, this.state.context);
        switch (legacyType(field, this.legacyKey)) {
          case LegacyDocValuesType.BYTES_FIXED_SORTED:
            instance = this.loadBytesFixedSorted(field, data, index);
            break;
          case LegacyDocValuesType.BYTES_VAR_SORTED:
            instance = this.loadBytesVarSorted(field, data, index);
            break;
          default:
            throw new AssertionError();
        }
        CodecUtil.checkEOF(data);
        CodecUtil.checkEOF(index);
        success = true;
      } finally {
        if (success) {
          IOUtils.close(data, index);
        } else {
          IOUtils.closeWhileHandlingException(data, index);
        }
      }
      if (!this.merging) {
        this.sortedInstances.set(field.name, instance);
      }
    }
    return instance;
  }

  private loadBytesFixedSorted(field: FieldInfo, data: IndexInput, index: IndexInput): SortedDocValues {
    CodecUtil.checkHeader(data, F.BYTES_FIXED_SORTED_CODEC_NAME_DAT, F.BYTES_FIXED_SORTED_VERSION_START, F.BYTES_FIXED_SORTED_VERSION_CURRENT);
    CodecUtil.checkHeader(index, F.BYTES_FIXED_SORTED_CODEC_NAME_IDX, F.BYTES_FIXED_SORTED_VERSION_START, F.BYTES_FIXED_SORTED_VERSION_CURRENT);

    const fixedLength = data.readInt();
    const valueCount = index.readInt();

    const bytes = new PagedBytes(16);
    bytes.copy(data, fixedLength * valueCount);
    const bytesReader = bytes.freeze(true);
    const reader = PackedInts.getReader(index);
    const bytesUsed = bytesReader.ramBytesUsed() + reader.ramBytesUsed();
    this.account(field, "fixed sorted", bytesUsed);

    return this.correctBuggyOrds(
      new (class extends SortedDocValues {
        constructor() {
          super();
        }
        getOrd(docID: number): number {
          return Number(reader.get(docID));
        }
        lookupOrd(ord: number): BytesRef {
          const term = new BytesRef();
          bytesReader.fillSlice(term, fixedLength * ord, fixedLength);
          return term;
        }
        getValueCount(): number {
          return valueCount;
        }
      })(),
    );
  }

  private loadBytesVarSorted(field: FieldInfo, data: IndexInput, index: IndexInput): SortedDocValues {
    CodecUtil.checkHeader(data, F.BYTES_VAR_SORTED_CODEC_NAME_DAT, F.BYTES_VAR_SORTED_VERSION_START, F.BYTES_VAR_SORTED_VERSION_CURRENT);
    CodecUtil.checkHeader(index, F.BYTES_VAR_SORTED_CODEC_NAME_IDX, F.BYTES_VAR_SORTED_VERSION_START, F.BYTES_VAR_SORTED_VERSION_CURRENT);

    const maxAddress = Number(index.readLong());
    const bytes = new PagedBytes(16);
    bytes.copy(data, maxAddress);
    const bytesReader = bytes.freeze(true);
    const addressReader = PackedInts.getReader(index);
    const ordsReader = PackedInts.getReader(index);

    const valueCount = addressReader.size() - 1;
    const bytesUsed = bytesReader.ramBytesUsed() + addressReader.ramBytesUsed() + ordsReader.ramBytesUsed();
    this.account(field, "var sorted", bytesUsed);

    return this.correctBuggyOrds(
      new (class extends SortedDocValues {
        constructor() {
          super();
        }
        getOrd(docID: number): number {
          return Number(ordsReader.get(docID));
        }
        lookupOrd(ord: number): BytesRef {
          const term = new BytesRef();
          const startAddress = Number(addressReader.get(ord));
          const endAddress = Number(addressReader.get(ord + 1));
          bytesReader.fillSlice(term, startAddress, endAddress - startAddress);
          return term;
        }
        getValueCount(): number {
          return valueCount;
        }
      })(),
    );
  }

  // detects and corrects LUCENE-4717 in old indexes
  private correctBuggyOrds(in_: SortedDocValues): SortedDocValues {
    const maxDoc = this.state.segmentInfo.maxDoc();
    for (let i = 0; i < maxDoc; i++) {
      if (in_.getOrd(i) === 0) {
        return in_; // ok
      }
    }

    // we had ord holes, return an ord-shifting-impl that corrects the bug
    return new (class extends SortedDocValues {
      constructor() {
        super();
      }
      getOrd(docID: number): number {
        return in_.getOrd(docID) - 1;
      }
      lookupOrd(ord: number): BytesRef {
        return in_.lookupOrd(ord + 1);
      }
      getValueCount(): number {
        return in_.getValueCount() - 1;
      }
    })();
  }

  getSortedNumeric(_field: FieldInfo): SortedNumericDocValues {
    throw new IllegalStateException("Lucene 4.0 does not support SortedNumeric: how did you pull this off?");
  }

  getSortedSet(_field: FieldInfo): SortedSetDocValues {
    throw new IllegalStateException("Lucene 4.0 does not support SortedSet: how did you pull this off?");
  }

  getDocsWithField(_field: FieldInfo): Bits {
    return new Bits.MatchAllBits(this.state.segmentInfo.maxDoc());
  }

  close(): void {
    this.dir.close();
  }

  ramBytesUsed(): number {
    return this.ramBytesUsed_;
  }

  getChildResources(): readonly Accountable[] {
    return Accountables.namedAccountables("field", this.instanceInfo);
  }

  checkIntegrity(): void {}

  override getMergeInstance(): DocValuesProducer {
    return new Lucene40DocValuesReader(this);
  }

  override toString(): string {
    return "Lucene40DocValuesReader";
  }
}
