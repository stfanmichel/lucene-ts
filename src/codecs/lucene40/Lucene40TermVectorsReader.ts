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

// Port of org.apache.lucene.codecs.lucene40.Lucene40TermVectorsReader (Lucene 5.2.1 backward-codecs).
// Deviations: Java long file pointers are numbers (tvx stores them as 8-byte longs: readLong() -> Number);
// java.util.Iterator<String> of Fields is a JS iterator; the deprecated DocsAndPositionsEnum.OLD_NULL_SEMANTICS flag is a
// local constant.

import { AssertionError, NegativeArraySizeException, UnsupportedOperationException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import { FieldInfos } from "../../index/FieldInfos.js";
import { Fields } from "../../index/Fields.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { PostingsEnum } from "../../index/PostingsEnum.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import { Terms } from "../../index/Terms.js";
import { TermsEnum, TermsEnumSeekStatus } from "../../index/TermsEnum.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { lassert } from "../../util/assertions.js";
import type { Bits } from "../../util/Bits.js";
import { BytesRef } from "../../util/BytesRef.js";
import { BytesRefBuilder } from "../../util/BytesRefBuilder.js";
import { IOUtils } from "../../util/IOUtils.js";
import { CodecUtil } from "../CodecUtil.js";
import { TermVectorsReader } from "../TermVectorsReader.js";

const OLD_NULL_SEMANTICS = 1 << 14; // DocsAndPositionsEnum.OLD_NULL_SEMANTICS (deprecated)

const STORE_POSITIONS_WITH_TERMVECTOR = 0x1;
const STORE_OFFSET_WITH_TERMVECTOR = 0x2;
const STORE_PAYLOAD_WITH_TERMVECTOR = 0x4;

// NOTE: sort of a silly class, since you can get the freq() already by TermsEnum.totalTermFreq
class TVDocsEnum extends PostingsEnum {
  private didNext = false;
  private doc = -1;
  private freq_ = 0;
  private liveDocs: Bits | null = null;

  constructor() {
    super();
  }

  freq(): number {
    return this.freq_;
  }

  docID(): number {
    return this.doc;
  }

  nextDoc(): number {
    if (!this.didNext && (this.liveDocs === null || this.liveDocs.get(0))) {
      this.didNext = true;
      return (this.doc = 0);
    } else {
      return (this.doc = PostingsEnum.NO_MORE_DOCS);
    }
  }

  advance(target: number): number {
    return this.slowAdvance(target);
  }

  reset(liveDocs: Bits | null, freq: number): void {
    this.liveDocs = liveDocs;
    this.freq_ = freq;
    this.doc = -1;
    this.didNext = false;
  }

  cost(): number {
    return 1;
  }

  getPayload(): BytesRef | null {
    return null;
  }

  nextPosition(): number {
    return -1;
  }

  startOffset(): number {
    return -1;
  }

  endOffset(): number {
    return -1;
  }
}

class TVPostingsEnum extends PostingsEnum {
  private didNext = false;
  private doc = -1;
  private nextPos = 0;
  private liveDocs: Bits | null = null;
  private positions: Int32Array | null = null;
  private startOffsets: Int32Array | null = null;
  private endOffsets: Int32Array | null = null;
  private payloadOffsets: Int32Array | null = null;
  private readonly payload = new BytesRef();
  private payloadBytes: Uint8Array | null = null;

  constructor() {
    super();
  }

  freq(): number {
    if (this.positions !== null) {
      return this.positions.length;
    } else {
      lassert(() => this.startOffsets !== null);
      return this.startOffsets!.length;
    }
  }

  docID(): number {
    return this.doc;
  }

  nextDoc(): number {
    if (!this.didNext && (this.liveDocs === null || this.liveDocs.get(0))) {
      this.didNext = true;
      return (this.doc = 0);
    } else {
      return (this.doc = PostingsEnum.NO_MORE_DOCS);
    }
  }

  advance(target: number): number {
    return this.slowAdvance(target);
  }

  reset(
    liveDocs: Bits | null,
    positions: Int32Array | null,
    startOffsets: Int32Array | null,
    endOffsets: Int32Array | null,
    payloadLengths: Int32Array | null,
    payloadBytes: Uint8Array | null,
  ): void {
    this.liveDocs = liveDocs;
    this.positions = positions;
    this.startOffsets = startOffsets;
    this.endOffsets = endOffsets;
    this.payloadOffsets = payloadLengths;
    this.payloadBytes = payloadBytes;
    this.doc = -1;
    this.didNext = false;
    this.nextPos = 0;
  }

  getPayload(): BytesRef | null {
    if (this.payloadOffsets === null) {
      return null;
    } else {
      const off = this.payloadOffsets[this.nextPos - 1]!;
      const end = this.nextPos === this.payloadOffsets.length ? this.payloadBytes!.length : this.payloadOffsets[this.nextPos]!;
      if (end - off === 0) {
        return null;
      }
      this.payload.bytes = this.payloadBytes!;
      this.payload.offset = off;
      this.payload.length = end - off;
      return this.payload;
    }
  }

  nextPosition(): number {
    lassert(() => (this.positions !== null && this.nextPos < this.positions.length) || (this.startOffsets !== null && this.nextPos < this.startOffsets.length));

    if (this.positions !== null) {
      return this.positions[this.nextPos++]!;
    } else {
      this.nextPos++;
      return -1;
    }
  }

  startOffset(): number {
    if (this.startOffsets === null) {
      return -1;
    } else {
      return this.startOffsets[this.nextPos - 1]!;
    }
  }

  endOffset(): number {
    if (this.endOffsets === null) {
      return -1;
    } else {
      return this.endOffsets[this.nextPos - 1]!;
    }
  }

  cost(): number {
    return 1;
  }
}

/** Java: new int[n] (NegativeArraySizeException when n < 0) */
function newIntArray(n: number): Int32Array {
  if (n < 0) throw new NegativeArraySizeException(String(n));
  return new Int32Array(n);
}

/** Java: new byte[n] */
function newByteArray(n: number): Uint8Array {
  if (n < 0) throw new NegativeArraySizeException(String(n));
  return new Uint8Array(n);
}

/**
 * Lucene 4.0 Term Vectors reader.
 * @deprecated only for reading 4.0 and 4.1 segments
 */
export class Lucene40TermVectorsReader extends TermVectorsReader {
  static readonly STORE_POSITIONS_WITH_TERMVECTOR = STORE_POSITIONS_WITH_TERMVECTOR;
  static readonly STORE_OFFSET_WITH_TERMVECTOR = STORE_OFFSET_WITH_TERMVECTOR;
  static readonly STORE_PAYLOAD_WITH_TERMVECTOR = STORE_PAYLOAD_WITH_TERMVECTOR;

  /** Extension of vectors fields file */
  static readonly VECTORS_FIELDS_EXTENSION = "tvf";
  /** Extension of vectors documents file */
  static readonly VECTORS_DOCUMENTS_EXTENSION = "tvd";
  /** Extension of vectors index file */
  static readonly VECTORS_INDEX_EXTENSION = "tvx";

  static readonly CODEC_NAME_FIELDS = "Lucene40TermVectorsFields";
  static readonly CODEC_NAME_DOCS = "Lucene40TermVectorsDocs";
  static readonly CODEC_NAME_INDEX = "Lucene40TermVectorsIndex";

  static readonly VERSION_NO_PAYLOADS = 0;
  static readonly VERSION_PAYLOADS = 1;
  static readonly VERSION_START = Lucene40TermVectorsReader.VERSION_NO_PAYLOADS;
  static readonly VERSION_CURRENT = Lucene40TermVectorsReader.VERSION_PAYLOADS;

  static readonly HEADER_LENGTH_FIELDS = CodecUtil.headerLength(Lucene40TermVectorsReader.CODEC_NAME_FIELDS);
  static readonly HEADER_LENGTH_DOCS = CodecUtil.headerLength(Lucene40TermVectorsReader.CODEC_NAME_DOCS);
  static readonly HEADER_LENGTH_INDEX = CodecUtil.headerLength(Lucene40TermVectorsReader.CODEC_NAME_INDEX);

  private fieldInfos!: FieldInfos;

  private tvx: IndexInput | null = null;
  private tvd: IndexInput | null = null;
  private tvf: IndexInput | null = null;
  private size_ = 0;
  private numTotalDocs = 0;

  /** Used by clone. */
  constructor(fieldInfos: FieldInfos, tvx: IndexInput | null, tvd: IndexInput | null, tvf: IndexInput | null, size: number, numTotalDocs: number);
  /** Sole constructor. */
  constructor(d: Directory, si: SegmentInfo, fieldInfos: FieldInfos, context: IOContext);
  constructor(a: FieldInfos | Directory, b: IndexInput | SegmentInfo | null, c?: FieldInfos | IndexInput | null, d?: IOContext | IndexInput | null, e?: number, f?: number) {
    super();
    if (a instanceof FieldInfos) {
      this.fieldInfos = a;
      this.tvx = b as IndexInput | null;
      this.tvd = c as IndexInput | null;
      this.tvf = d as IndexInput | null;
      this.size_ = e!;
      this.numTotalDocs = f!;
      return;
    }
    const dir = a;
    const si = b as SegmentInfo;
    const fieldInfos = c as FieldInfos;
    const context = d as IOContext;
    const C = Lucene40TermVectorsReader;
    const segment = si.name;
    const size = si.maxDoc();

    let success = false;

    try {
      const idxName = IndexFileNames.segmentFileName(segment, "", C.VECTORS_INDEX_EXTENSION)!;
      this.tvx = dir.openInput(idxName, context);
      const tvxVersion = CodecUtil.checkHeader(this.tvx, C.CODEC_NAME_INDEX, C.VERSION_START, C.VERSION_CURRENT);

      let fn = IndexFileNames.segmentFileName(segment, "", C.VECTORS_DOCUMENTS_EXTENSION)!;
      this.tvd = dir.openInput(fn, context);
      const tvdVersion = CodecUtil.checkHeader(this.tvd, C.CODEC_NAME_DOCS, C.VERSION_START, C.VERSION_CURRENT);
      fn = IndexFileNames.segmentFileName(segment, "", C.VECTORS_FIELDS_EXTENSION)!;
      this.tvf = dir.openInput(fn, context);
      const tvfVersion = CodecUtil.checkHeader(this.tvf, C.CODEC_NAME_FIELDS, C.VERSION_START, C.VERSION_CURRENT);
      lassert(() => C.HEADER_LENGTH_INDEX === this.tvx!.getFilePointer());
      lassert(() => C.HEADER_LENGTH_DOCS === this.tvd!.getFilePointer());
      lassert(() => C.HEADER_LENGTH_FIELDS === this.tvf!.getFilePointer());
      if (tvxVersion !== tvdVersion) {
        throw new CorruptIndexException("version mismatch: tvx=" + tvxVersion + " != tvd=" + tvdVersion, this.tvd);
      }
      if (tvxVersion !== tvfVersion) {
        throw new CorruptIndexException("version mismatch: tvx=" + tvxVersion + " != tvf=" + tvfVersion, this.tvf);
      }

      // Java: (int) (tvx.length()-HEADER_LENGTH_INDEX >> 4)
      this.numTotalDocs = (this.tvx.length() - C.HEADER_LENGTH_INDEX) >> 4;

      this.size_ = this.numTotalDocs;
      lassert(() => size === 0 || this.numTotalDocs === size);

      this.fieldInfos = fieldInfos;
      success = true;
    } finally {
      // With lock-less commits, it's entirely possible (and fine) to hit a FileNotFound exception above. In this case, we
      // want to explicitly close any subset of things that were opened so that we don't have to wait for a GC to do so.
      if (!success) {
        try {
          this.close();
        } catch {
          // ensure we throw our original exception
        }
      }
    }
  }

  // Not private to avoid synthetic access$NNN methods
  /** @internal */
  seekTvx(docNum: number): void {
    this.tvx!.seek(docNum * 16 + Lucene40TermVectorsReader.HEADER_LENGTH_INDEX);
  }

  /** @internal */
  tvfInput(): IndexInput {
    return this.tvf!;
  }

  /** @internal */
  tvdInput(): IndexInput {
    return this.tvd!;
  }

  /** @internal */
  tvxInput(): IndexInput {
    return this.tvx!;
  }

  /** @internal */
  fieldInfosOf(): FieldInfos {
    return this.fieldInfos;
  }

  close(): void {
    IOUtils.close(this.tvx, this.tvd, this.tvf);
  }

  /** @return The number of documents in the reader */
  size(): number {
    return this.size_;
  }

  get(docID: number): Fields | null {
    if (this.tvx !== null) {
      const fields = new TVFields(this, docID);
      if (fields.size() === 0) {
        // TODO: we can improve writer here, eg write 0 into tvx file, so we know on first read from tvx that this doc has no TVs
        return null;
      } else {
        return fields;
      }
    } else {
      return null;
    }
  }

  clone(): TermVectorsReader {
    let cloneTvx: IndexInput | null = null;
    let cloneTvd: IndexInput | null = null;
    let cloneTvf: IndexInput | null = null;

    // These are null when a TermVectorsReader was created on a segment that did not have term vectors saved
    if (this.tvx !== null && this.tvd !== null && this.tvf !== null) {
      cloneTvx = this.tvx.clone();
      cloneTvd = this.tvd.clone();
      cloneTvf = this.tvf.clone();
    }

    return new Lucene40TermVectorsReader(this.fieldInfos, cloneTvx, cloneTvd, cloneTvf, this.size_, this.numTotalDocs);
  }

  ramBytesUsed(): number {
    return 0;
  }

  getChildResources(): readonly Accountable[] {
    return [];
  }

  checkIntegrity(): void {}

  override toString(): string {
    return "Lucene40TermVectorsReader";
  }
}

class TVFields extends Fields {
  private readonly fieldNumbers: Int32Array | null;
  private readonly fieldFPs: Float64Array | null;
  private readonly fieldNumberToIndex = new Map<number, number>();

  constructor(
    private readonly outer: Lucene40TermVectorsReader,
    docID: number,
  ) {
    super();
    const tvx = outer.tvxInput();
    const tvd = outer.tvdInput();
    outer.seekTvx(docID);
    tvd.seek(Number(tvx.readLong()));

    const fieldCount = tvd.readVInt();
    lassert(() => fieldCount >= 0);
    if (fieldCount !== 0) {
      this.fieldNumbers = newIntArray(fieldCount);
      this.fieldFPs = new Float64Array(fieldCount);
      for (let fieldUpto = 0; fieldUpto < fieldCount; fieldUpto++) {
        const fieldNumber = tvd.readVInt();
        this.fieldNumbers[fieldUpto] = fieldNumber;
        this.fieldNumberToIndex.set(fieldNumber, fieldUpto);
      }

      let position = Number(tvx.readLong());
      this.fieldFPs[0] = position;
      for (let fieldUpto = 1; fieldUpto < fieldCount; fieldUpto++) {
        position += Number(tvd.readVLong());
        this.fieldFPs[fieldUpto] = position;
      }
    } else {
      // TODO: we can improve writer here, eg write 0 into tvx file, so we know on first read from tvx that this doc has no TVs
      this.fieldNumbers = null;
      this.fieldFPs = null;
    }
  }

  [Symbol.iterator](): Iterator<string> {
    let fieldUpto = 0;
    const fieldNumbers = this.fieldNumbers;
    const fieldInfos = this.outer.fieldInfosOf();
    return {
      next: (): IteratorResult<string> => {
        if (fieldNumbers !== null && fieldUpto < fieldNumbers.length) {
          return { done: false, value: fieldInfos.fieldInfo(fieldNumbers[fieldUpto++]!)!.name };
        } else {
          return { done: true, value: undefined };
        }
      },
    };
  }

  terms(field: string): Terms | null {
    const fieldInfo: FieldInfo | null = this.outer.fieldInfosOf().fieldInfo(field);
    if (fieldInfo === null) {
      // No such field
      return null;
    }

    const fieldIndex = this.fieldNumberToIndex.get(fieldInfo.number);
    if (fieldIndex === undefined) {
      // Term vectors were not indexed for this field
      return null;
    }

    return new TVTerms(this.outer, this.fieldFPs![fieldIndex]!);
  }

  size(): number {
    if (this.fieldNumbers === null) {
      return 0;
    } else {
      return this.fieldNumbers.length;
    }
  }
}

class TVTerms extends Terms {
  private readonly numTerms: number;
  private readonly tvfFPStart: number;
  private readonly storePositions: boolean;
  private readonly storeOffsets: boolean;
  private readonly storePayloads: boolean;

  constructor(
    private readonly outer: Lucene40TermVectorsReader,
    tvfFP: number,
  ) {
    super();
    const tvf = outer.tvfInput();
    tvf.seek(tvfFP);
    this.numTerms = tvf.readVInt();
    const bits = tvf.readByte();
    this.storePositions = (bits & STORE_POSITIONS_WITH_TERMVECTOR) !== 0;
    this.storeOffsets = (bits & STORE_OFFSET_WITH_TERMVECTOR) !== 0;
    this.storePayloads = (bits & STORE_PAYLOAD_WITH_TERMVECTOR) !== 0;
    this.tvfFPStart = tvf.getFilePointer();
  }

  iterator(): TermsEnum {
    const termsEnum = new TVTermsEnum(this.outer);
    termsEnum.reset(this.numTerms, this.tvfFPStart, this.storePositions, this.storeOffsets, this.storePayloads);
    return termsEnum;
  }

  size(): number {
    return this.numTerms;
  }

  getSumTotalTermFreq(): number {
    return -1;
  }

  getSumDocFreq(): number {
    // Every term occurs in just one doc:
    return this.numTerms;
  }

  getDocCount(): number {
    return 1;
  }

  hasFreqs(): boolean {
    return true;
  }

  hasOffsets(): boolean {
    return this.storeOffsets;
  }

  hasPositions(): boolean {
    return this.storePositions;
  }

  hasPayloads(): boolean {
    return this.storePayloads;
  }
}

class TVTermsEnum extends TermsEnum {
  private readonly tvf: IndexInput;
  private numTerms = 0;
  private nextTerm = 0;
  private freq = 0;
  private readonly lastTerm = new BytesRefBuilder();
  private readonly termB = new BytesRefBuilder();
  private storePositions = false;
  private storeOffsets = false;
  private storePayloads = false;
  private tvfFP = 0;

  private positions: Int32Array | null = null;
  private startOffsets: Int32Array | null = null;
  private endOffsets: Int32Array | null = null;

  // one shared byte[] for any term's payloads
  private payloadOffsets: Int32Array | null = null;
  private lastPayloadLength = 0;
  private payloadData: Uint8Array | null = null;

  // NOTE: tvf is pre-positioned by caller
  constructor(outer: Lucene40TermVectorsReader) {
    super();
    this.tvf = outer.tvfInput().clone();
  }

  reset(numTerms: number, tvfFPStart: number, storePositions: boolean, storeOffsets: boolean, storePayloads: boolean): void {
    this.numTerms = numTerms;
    this.storePositions = storePositions;
    this.storeOffsets = storeOffsets;
    this.storePayloads = storePayloads;
    this.nextTerm = 0;
    this.tvf.seek(tvfFPStart);
    this.tvfFP = tvfFPStart;
    this.positions = null;
    this.startOffsets = null;
    this.endOffsets = null;
    this.payloadOffsets = null;
    this.payloadData = null;
    this.lastPayloadLength = -1;
  }

  // NOTE: slow! (linear scan)
  seekCeil(text: BytesRef): TermsEnumSeekStatus {
    if (this.nextTerm !== 0) {
      const cmp = text.compareTo(this.termB.get());
      if (cmp < 0) {
        this.nextTerm = 0;
        this.tvf.seek(this.tvfFP);
      } else if (cmp === 0) {
        return TermsEnumSeekStatus.FOUND;
      }
    }

    while (this.next() !== null) {
      const cmp = text.compareTo(this.termB.get());
      if (cmp < 0) {
        return TermsEnumSeekStatus.NOT_FOUND;
      } else if (cmp === 0) {
        return TermsEnumSeekStatus.FOUND;
      }
    }

    return TermsEnumSeekStatus.END;
  }

  protected seekExactOrd(_ord: number): void {
    throw new UnsupportedOperationException();
  }

  next(): BytesRef | null {
    if (this.nextTerm >= this.numTerms) {
      return null;
    }
    const tvf = this.tvf;
    this.termB.copyBytes(this.lastTerm.get());
    const start = tvf.readVInt();
    const deltaLen = tvf.readVInt();
    this.termB.setLength(start + deltaLen);
    this.termB.grow(this.termB.length());
    tvf.readBytes(this.termB.bytes(), start, deltaLen);
    this.freq = tvf.readVInt();

    if (this.storePayloads) {
      this.positions = newIntArray(this.freq);
      this.payloadOffsets = newIntArray(this.freq);
      let totalPayloadLength = 0;
      let pos = 0;
      for (let posUpto = 0; posUpto < this.freq; posUpto++) {
        const code = tvf.readVInt();
        pos += code >>> 1;
        this.positions[posUpto] = pos;
        if ((code & 1) !== 0) {
          // length change
          this.lastPayloadLength = tvf.readVInt();
        }
        this.payloadOffsets[posUpto] = totalPayloadLength;
        totalPayloadLength = (totalPayloadLength + this.lastPayloadLength) | 0;
        lassert(() => totalPayloadLength >= 0);
      }
      this.payloadData = newByteArray(totalPayloadLength);
      tvf.readBytes(this.payloadData, 0, this.payloadData.length);
    } else if (this.storePositions /* no payloads */) {
      // TODO: we could maybe reuse last array, if we can somehow be careful about consumer never using two D&PEnums at once...
      this.positions = newIntArray(this.freq);
      let pos = 0;
      for (let posUpto = 0; posUpto < this.freq; posUpto++) {
        pos = (pos + tvf.readVInt()) | 0;
        this.positions[posUpto] = pos;
      }
    }

    if (this.storeOffsets) {
      this.startOffsets = newIntArray(this.freq);
      this.endOffsets = newIntArray(this.freq);
      let offset = 0;
      for (let posUpto = 0; posUpto < this.freq; posUpto++) {
        this.startOffsets[posUpto] = (offset + tvf.readVInt()) | 0;
        offset = this.endOffsets[posUpto] = (this.startOffsets[posUpto]! + tvf.readVInt()) | 0;
      }
    }

    this.lastTerm.copyBytes(this.termB.get());
    this.nextTerm++;
    return this.termB.get();
  }

  term(): BytesRef {
    return this.termB.get();
  }

  ord(): number {
    throw new UnsupportedOperationException();
  }

  docFreq(): number {
    return 1;
  }

  totalTermFreq(): number {
    return this.freq;
  }

  postings(liveDocs: Bits | null, reuse: PostingsEnum | null, flags: number = PostingsEnum.FREQS): PostingsEnum | null {
    if (PostingsEnum.featureRequested(flags, PostingsEnum.POSITIONS)) {
      if (this.storePositions || this.storeOffsets) {
        let docsAndPositionsEnum: TVPostingsEnum;
        if (reuse !== null && reuse instanceof TVPostingsEnum) {
          docsAndPositionsEnum = reuse;
        } else {
          docsAndPositionsEnum = new TVPostingsEnum();
        }
        docsAndPositionsEnum.reset(liveDocs, this.positions, this.startOffsets, this.endOffsets, this.payloadOffsets, this.payloadData);
        return docsAndPositionsEnum;
      } else if (PostingsEnum.featureRequested(flags, OLD_NULL_SEMANTICS)) {
        return null;
      }
    }

    let docsEnum: TVDocsEnum;
    if (reuse !== null && reuse instanceof TVDocsEnum) {
      docsEnum = reuse;
    } else {
      docsEnum = new TVDocsEnum();
    }
    docsEnum.reset(liveDocs, this.freq);
    return docsEnum;
  }
}
