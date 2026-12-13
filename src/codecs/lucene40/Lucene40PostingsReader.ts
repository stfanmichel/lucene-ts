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

// Port of org.apache.lucene.codecs.lucene40.Lucene40PostingsReader (Lucene 5.2.1 backward-codecs).
// Deviations: file pointers are numbers; the Java inner (non-static) classes are module-level classes that receive the
// reader; int[] buffers are Int32Array; Arrays.fill -> TypedArray.fill.

import type { FieldInfo } from "../../index/FieldInfo.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import { PostingsEnum } from "../../index/PostingsEnum.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import type { TermState } from "../../index/TermState.js";
import { DocIdSetIterator } from "../../search/DocIdSetIterator.js";
import type { DataInput } from "../../store/DataInput.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { lassert } from "../../util/assertions.js";
import type { Bits } from "../../util/Bits.js";
import type { BytesRef } from "../../util/BytesRef.js";
import { BytesRefBuilder } from "../../util/BytesRefBuilder.js";
import { IOUtils } from "../../util/IOUtils.js";
import { BlockTermState } from "../BlockTermState.js";
import { CodecUtil } from "../CodecUtil.js";
import { PostingsReaderBase } from "../PostingsReaderBase.js";
import { Lucene40PostingsFormat } from "./Lucene40PostingsFormat.js";
import { Lucene40SkipListReader } from "./Lucene40SkipListReader.js";

const NO_MORE_DOCS = DocIdSetIterator.NO_MORE_DOCS;
const BUFFERSIZE = 64;

// Must keep final because we do non-standard clone
class StandardTermState extends BlockTermState {
  freqOffset = 0;
  proxOffset = 0;
  skipOffset = 0;

  constructor() {
    super();
  }

  override clone(): StandardTermState {
    const other = new StandardTermState();
    other.copyFrom(this);
    return other;
  }

  override copyFrom(_other: TermState): void {
    super.copyFrom(_other);
    const other = _other as StandardTermState;
    this.freqOffset = other.freqOffset;
    this.proxOffset = other.proxOffset;
    this.skipOffset = other.skipOffset;
  }

  override toString(): string {
    return super.toString() + " freqFP=" + this.freqOffset + " proxFP=" + this.proxOffset + " skipOffset=" + this.skipOffset;
  }
}

/**
 * Reader for 4.0 postings format
 * @deprecated Only for reading old 4.0 segments
 */
export class Lucene40PostingsReader extends PostingsReaderBase {
  static readonly TERMS_CODEC = "Lucene40PostingsWriterTerms";
  static readonly FRQ_CODEC = "Lucene40PostingsWriterFrq";
  static readonly PRX_CODEC = "Lucene40PostingsWriterPrx";

  // Increment version to change it:
  static readonly VERSION_START = 0;
  static readonly VERSION_LONG_SKIP = 1;
  static readonly VERSION_CURRENT = Lucene40PostingsReader.VERSION_LONG_SKIP;

  /** @internal */ readonly freqIn: IndexInput | null = null;
  /** @internal */ readonly proxIn: IndexInput | null = null;

  /** @internal */ skipInterval = 0;
  /** @internal */ maxSkipLevels = 0;
  /** @internal */ skipMinimum = 0;

  /** Sole constructor. */
  constructor(dir: Directory, fieldInfos: FieldInfos, segmentInfo: SegmentInfo, ioContext: IOContext, segmentSuffix: string) {
    super();
    let success = false;
    let freqIn: IndexInput | null = null;
    let proxIn: IndexInput | null = null;
    try {
      freqIn = dir.openInput(IndexFileNames.segmentFileName(segmentInfo.name, segmentSuffix, Lucene40PostingsFormat.FREQ_EXTENSION), ioContext);
      CodecUtil.checkHeader(freqIn, Lucene40PostingsReader.FRQ_CODEC, Lucene40PostingsReader.VERSION_START, Lucene40PostingsReader.VERSION_CURRENT);
      // TODO: hasProx should (somehow!) become codec private, ...
      if (fieldInfos.hasProx()) {
        proxIn = dir.openInput(IndexFileNames.segmentFileName(segmentInfo.name, segmentSuffix, Lucene40PostingsFormat.PROX_EXTENSION), ioContext);
        CodecUtil.checkHeader(proxIn, Lucene40PostingsReader.PRX_CODEC, Lucene40PostingsReader.VERSION_START, Lucene40PostingsReader.VERSION_CURRENT);
      } else {
        proxIn = null;
      }
      (this as { freqIn: IndexInput | null }).freqIn = freqIn;
      (this as { proxIn: IndexInput | null }).proxIn = proxIn;
      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(freqIn, proxIn);
      }
    }
  }

  init(termsIn: IndexInput, _state: SegmentReadState): void {
    // Make sure we are talking to the matching past writer
    CodecUtil.checkHeader(termsIn, Lucene40PostingsReader.TERMS_CODEC, Lucene40PostingsReader.VERSION_START, Lucene40PostingsReader.VERSION_CURRENT);

    this.skipInterval = termsIn.readInt();
    this.maxSkipLevels = termsIn.readInt();
    this.skipMinimum = termsIn.readInt();
  }

  newTermState(): BlockTermState {
    return new StandardTermState();
  }

  close(): void {
    try {
      if (this.freqIn !== null) {
        this.freqIn.close();
      }
    } finally {
      if (this.proxIn !== null) {
        this.proxIn.close();
      }
    }
  }

  decodeTerm(_longs: number[], input: DataInput, fieldInfo: FieldInfo, _termState: BlockTermState, absolute: boolean): void {
    const termState = _termState as StandardTermState;
    if (absolute) {
      termState.freqOffset = 0;
      termState.proxOffset = 0;
    }

    termState.freqOffset += Number(input.readVLong());
    lassert(() => termState.freqOffset < this.freqIn!.length());

    if (termState.docFreq >= this.skipMinimum) {
      termState.skipOffset = Number(input.readVLong());
      lassert(() => termState.freqOffset + termState.skipOffset < this.freqIn!.length());
    } else {
      // undefined
    }

    if (fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS) {
      termState.proxOffset += Number(input.readVLong());
    }
  }

  postings(fieldInfo: FieldInfo, termState: BlockTermState, liveDocs: Bits | null, reuse: PostingsEnum | null, flags: number): PostingsEnum {
    const hasPositions = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
    if (PostingsEnum.featureRequested(flags, PostingsEnum.POSITIONS) && hasPositions) {
      return this.fullPostings(fieldInfo, termState, liveDocs, reuse, flags);
    }

    if (this.canReuse(reuse, liveDocs)) {
      return (reuse as SegmentDocsEnumBase).resetEnum(fieldInfo, termState as StandardTermState);
    }
    return this.newDocsEnum(liveDocs, fieldInfo, termState as StandardTermState);
  }

  private canReuse(reuse: PostingsEnum | null, liveDocs: Bits | null): boolean {
    if (reuse !== null && reuse instanceof SegmentDocsEnumBase) {
      const docsEnum = reuse;
      // If you are using ParellelReader, and pass in a reused DocsEnum, it could have come from another reader also
      // using standard codec
      if (docsEnum.startFreqIn === this.freqIn) {
        // we only reuse if the the actual the incoming enum has the same liveDocs as the given liveDocs
        return liveDocs === docsEnum.liveDocs;
      }
    }
    return false;
  }

  private newDocsEnum(liveDocs: Bits | null, fieldInfo: FieldInfo, termState: StandardTermState): PostingsEnum {
    if (liveDocs === null) {
      return new AllDocsSegmentDocsEnum(this, this.freqIn!).resetEnum(fieldInfo, termState);
    } else {
      return new LiveDocsSegmentDocsEnum(this, this.freqIn!, liveDocs).resetEnum(fieldInfo, termState);
    }
  }

  protected fullPostings(fieldInfo: FieldInfo, termState: BlockTermState, liveDocs: Bits | null, reuse: PostingsEnum | null, _flags: number): PostingsEnum {
    const hasOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;

    // TODO: can we optimize if FLAG_PAYLOADS / FLAG_OFFSETS isn't passed?

    // TODO: refactor
    if (fieldInfo.hasPayloads() || hasOffsets) {
      let docsEnum: SegmentFullPositionsEnum;
      if (reuse === null || !(reuse instanceof SegmentFullPositionsEnum)) {
        docsEnum = new SegmentFullPositionsEnum(this, this.freqIn!, this.proxIn!);
      } else {
        docsEnum = reuse;
        if (docsEnum.startFreqIn !== this.freqIn) {
          // If you are using ParellelReader, and pass in a reused DocsEnum, it could have come from another reader
          // also using standard codec
          docsEnum = new SegmentFullPositionsEnum(this, this.freqIn!, this.proxIn!);
        }
      }
      return docsEnum.resetEnum(fieldInfo, termState as StandardTermState, liveDocs);
    } else {
      let docsEnum: SegmentDocsAndPositionsEnum;
      if (reuse === null || !(reuse instanceof SegmentDocsAndPositionsEnum)) {
        docsEnum = new SegmentDocsAndPositionsEnum(this, this.freqIn!, this.proxIn!);
      } else {
        docsEnum = reuse;
        if (docsEnum.startFreqIn !== this.freqIn) {
          docsEnum = new SegmentDocsAndPositionsEnum(this, this.freqIn!, this.proxIn!);
        }
      }
      return docsEnum.resetEnum(fieldInfo, termState as StandardTermState, liveDocs);
    }
  }

  ramBytesUsed(): number {
    return 0;
  }

  getChildResources(): readonly Accountable[] {
    return [];
  }

  checkIntegrity(): void {}

  override toString(): string {
    return this.constructor.name + "(positions=" + (this.proxIn !== null) + ")";
  }
}

abstract class SegmentDocsEnumBase extends PostingsEnum {
  protected readonly docs = new Int32Array(BUFFERSIZE);
  protected readonly freqs = new Int32Array(BUFFERSIZE);

  readonly freqIn: IndexInput; // reuse
  readonly startFreqIn: IndexInput; // reuse
  skipper: Lucene40SkipListReader | null = null; // reuse - lazy loaded

  protected indexOmitsTF = false; // does current field omit term freq?
  protected storePayloads = false; // does current field store payloads?
  protected storeOffsets = false; // does current field store offsets?

  protected limit = 0; // number of docs in this posting
  protected ord = 0; // how many docs we've read
  protected doc = 0; // doc we last read
  protected accum = 0; // accumulator for doc deltas
  protected freq_ = 0; // freq we last read
  protected maxBufferedDocId = 0;

  protected start = 0;
  protected count = 0;

  protected freqOffset = 0;
  protected skipOffset = 0;

  protected skipped = false;
  readonly liveDocs: Bits | null;

  constructor(
    protected readonly reader: Lucene40PostingsReader,
    startFreqIn: IndexInput,
    liveDocs: Bits | null,
  ) {
    super();
    this.startFreqIn = startFreqIn;
    this.freqIn = startFreqIn.clone();
    this.liveDocs = liveDocs;
  }

  resetEnum(fieldInfo: FieldInfo, termState: StandardTermState): PostingsEnum {
    this.indexOmitsTF = fieldInfo.getIndexOptions() === IndexOptions.DOCS;
    this.storePayloads = fieldInfo.hasPayloads();
    this.storeOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
    this.freqOffset = termState.freqOffset;
    this.skipOffset = termState.skipOffset;

    // TODO: for full enum case (eg segment merging) this seek is unnecessary; maybe we can avoid in such cases
    this.freqIn.seek(termState.freqOffset);
    this.limit = termState.docFreq;
    lassert(() => this.limit > 0);
    this.ord = 0;
    this.doc = -1;
    this.accum = 0;
    this.skipped = false;

    this.start = -1;
    this.count = 0;
    this.freq_ = 1;
    if (this.indexOmitsTF) {
      this.freqs.fill(1);
    }
    this.maxBufferedDocId = -1;
    return this;
  }

  freq(): number {
    return this.freq_;
  }

  docID(): number {
    return this.doc;
  }

  advance(target: number): number {
    // last doc in our buffer is >= target, binary search + next()
    if (++this.start < this.count && this.maxBufferedDocId >= target) {
      if (this.count - this.start > 32) {
        // 32 seemed to be a sweetspot here so use binsearch if the pending results are a lot
        this.start = this.binarySearch(this.count - 1, this.start, target, this.docs);
        return this.nextDoc();
      } else {
        return this.linearScan(target);
      }
    }

    this.start = this.count; // buffer is consumed

    return (this.doc = this.skipTo(target));
  }

  private binarySearch(hi: number, low: number, target: number, docs: Int32Array): number {
    while (low <= hi) {
      const mid = (hi + low) >>> 1;
      const doc = docs[mid]!;
      if (doc < target) {
        low = mid + 1;
      } else if (doc > target) {
        hi = mid - 1;
      } else {
        low = mid;
        break;
      }
    }
    return low - 1;
  }

  readFreq(freqIn: IndexInput, code: number): number {
    if ((code & 1) !== 0) {
      // if low bit is set
      return 1; // freq is one
    } else {
      return freqIn.readVInt(); // else read freq
    }
  }

  protected abstract linearScan(scanTo: number): number;

  protected abstract scanTo(target: number): number;

  protected refill(): number {
    const doc = this.nextUnreadDoc();
    this.count = 0;
    this.start = -1;
    if (doc === NO_MORE_DOCS) {
      return NO_MORE_DOCS;
    }
    const numDocs = Math.min(this.docs.length, this.limit - this.ord);
    this.ord += numDocs;
    if (this.indexOmitsTF) {
      this.count = this.fillDocs(numDocs);
    } else {
      this.count = this.fillDocsAndFreqs(numDocs);
    }
    this.maxBufferedDocId = this.count > 0 ? this.docs[this.count - 1]! : NO_MORE_DOCS;
    return doc;
  }

  protected abstract nextUnreadDoc(): number;

  private fillDocs(size: number): number {
    const freqIn = this.freqIn;
    const docs = this.docs;
    let docAc = this.accum;
    for (let i = 0; i < size; i++) {
      docAc += freqIn.readVInt();
      docs[i] = docAc;
    }
    this.accum = docAc;
    return size;
  }

  private fillDocsAndFreqs(size: number): number {
    const freqIn = this.freqIn;
    const docs = this.docs;
    const freqs = this.freqs;
    let docAc = this.accum;
    for (let i = 0; i < size; i++) {
      const code = freqIn.readVInt();
      docAc += code >>> 1; // shift off low bit
      freqs[i] = this.readFreq(freqIn, code);
      docs[i] = docAc;
    }
    this.accum = docAc;
    return size;
  }

  private skipTo(target: number): number {
    const r = this.reader;
    if (target - r.skipInterval >= this.accum && this.limit >= r.skipMinimum) {
      // There are enough docs in the posting to have skip data, and it isn't too close.

      if (this.skipper === null) {
        // This is the first time this enum has ever been used for skipping -- do lazy init
        this.skipper = new Lucene40SkipListReader(this.freqIn.clone(), r.maxSkipLevels, r.skipInterval);
      }

      if (!this.skipped) {
        // This is the first time this posting has skipped since reset() was called, so now we load the skip data for
        // this posting
        this.skipper.initSkip(this.freqOffset + this.skipOffset, this.freqOffset, 0, this.limit, this.storePayloads, this.storeOffsets);

        this.skipped = true;
      }

      const newOrd = this.skipper.skipTo(target);

      if (newOrd > this.ord) {
        // Skipper moved
        this.ord = newOrd;
        this.accum = this.skipper.getDoc();
        this.freqIn.seek(this.skipper.getFreqPointer());
      }
    }
    return this.scanTo(target);
  }

  cost(): number {
    return this.limit;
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

  getPayload(): BytesRef | null {
    return null;
  }
}

class AllDocsSegmentDocsEnum extends SegmentDocsEnumBase {
  constructor(reader: Lucene40PostingsReader, startFreqIn: IndexInput) {
    super(reader, startFreqIn, null);
    lassert(() => this.liveDocs === null);
  }

  nextDoc(): number {
    if (++this.start < this.count) {
      this.freq_ = this.freqs[this.start]!;
      return (this.doc = this.docs[this.start]!);
    }
    return (this.doc = this.refill());
  }

  protected linearScan(scanTo: number): number {
    const docs = this.docs;
    const upTo = this.count;
    for (let i = this.start; i < upTo; i++) {
      const d = docs[i]!;
      if (scanTo <= d) {
        this.start = i;
        this.freq_ = this.freqs[i]!;
        return (this.doc = docs[i]!);
      }
    }
    return (this.doc = this.refill());
  }

  protected scanTo(target: number): number {
    let docAcc = this.accum;
    let frq = 1;
    const freqIn = this.freqIn;
    const omitTF = this.indexOmitsTF;
    const loopLimit = this.limit;
    for (let i = this.ord; i < loopLimit; i++) {
      const code = freqIn.readVInt();
      if (omitTF) {
        docAcc += code;
      } else {
        docAcc += code >>> 1; // shift off low bit
        frq = this.readFreq(freqIn, code);
      }
      if (docAcc >= target) {
        this.freq_ = frq;
        this.ord = i + 1;
        return (this.accum = docAcc);
      }
    }
    this.ord = this.limit;
    this.freq_ = frq;
    this.accum = docAcc;
    return NO_MORE_DOCS;
  }

  protected nextUnreadDoc(): number {
    if (this.ord++ < this.limit) {
      const code = this.freqIn.readVInt();
      if (this.indexOmitsTF) {
        this.accum += code;
      } else {
        this.accum += code >>> 1; // shift off low bit
        this.freq_ = this.readFreq(this.freqIn, code);
      }
      return this.accum;
    } else {
      return NO_MORE_DOCS;
    }
  }
}

class LiveDocsSegmentDocsEnum extends SegmentDocsEnumBase {
  constructor(reader: Lucene40PostingsReader, startFreqIn: IndexInput, liveDocs: Bits) {
    super(reader, startFreqIn, liveDocs);
    lassert(() => liveDocs !== null);
  }

  nextDoc(): number {
    const liveDocs = this.liveDocs!;
    for (let i = this.start + 1; i < this.count; i++) {
      const d = this.docs[i]!;
      if (liveDocs.get(d)) {
        this.start = i;
        this.freq_ = this.freqs[i]!;
        return (this.doc = d);
      }
    }
    this.start = this.count;
    return (this.doc = this.refill());
  }

  protected linearScan(scanTo: number): number {
    const docs = this.docs;
    const upTo = this.count;
    const liveDocs = this.liveDocs!;
    for (let i = this.start; i < upTo; i++) {
      const d = docs[i]!;
      if (scanTo <= d && liveDocs.get(d)) {
        this.start = i;
        this.freq_ = this.freqs[i]!;
        return (this.doc = docs[i]!);
      }
    }
    return (this.doc = this.refill());
  }

  protected scanTo(target: number): number {
    let docAcc = this.accum;
    let frq = 1;
    const freqIn = this.freqIn;
    const omitTF = this.indexOmitsTF;
    const loopLimit = this.limit;
    const liveDocs = this.liveDocs!;
    for (let i = this.ord; i < loopLimit; i++) {
      const code = freqIn.readVInt();
      if (omitTF) {
        docAcc += code;
      } else {
        docAcc += code >>> 1; // shift off low bit
        frq = this.readFreq(freqIn, code);
      }
      if (docAcc >= target && liveDocs.get(docAcc)) {
        this.freq_ = frq;
        this.ord = i + 1;
        return (this.accum = docAcc);
      }
    }
    this.ord = this.limit;
    this.freq_ = frq;
    this.accum = docAcc;
    return NO_MORE_DOCS;
  }

  protected nextUnreadDoc(): number {
    let docAcc = this.accum;
    let frq = 1;
    const freqIn = this.freqIn;
    const omitTF = this.indexOmitsTF;
    const loopLimit = this.limit;
    const liveDocs = this.liveDocs!;
    for (let i = this.ord; i < loopLimit; i++) {
      const code = freqIn.readVInt();
      if (omitTF) {
        docAcc += code;
      } else {
        docAcc += code >>> 1; // shift off low bit
        frq = this.readFreq(freqIn, code);
      }
      if (liveDocs.get(docAcc)) {
        this.freq_ = frq;
        this.ord = i + 1;
        return (this.accum = docAcc);
      }
    }
    this.ord = this.limit;
    this.freq_ = frq;
    this.accum = docAcc;
    return NO_MORE_DOCS;
  }
}

// TODO specialize DocsAndPosEnum too

// Decodes docs & positions. payloads nor offsets are present.
class SegmentDocsAndPositionsEnum extends PostingsEnum {
  readonly startFreqIn: IndexInput;
  private readonly freqIn: IndexInput;
  private readonly proxIn: IndexInput;
  limit = 0; // number of docs in this posting
  ord = 0; // how many docs we've read
  doc = -1; // doc we last read
  accum = 0; // accumulator for doc deltas
  freq_ = 0; // freq we last read
  position = 0;

  liveDocs: Bits | null = null;

  freqOffset = 0;
  skipOffset = 0;
  proxOffset = 0;

  posPendingCount = 0;

  skipped = false;
  skipper: Lucene40SkipListReader | null = null;
  private lazyProxPointer = 0;

  constructor(
    private readonly reader: Lucene40PostingsReader,
    freqIn: IndexInput,
    proxIn: IndexInput,
  ) {
    super();
    this.startFreqIn = freqIn;
    this.freqIn = freqIn.clone();
    this.proxIn = proxIn.clone();
  }

  resetEnum(fieldInfo: FieldInfo, termState: StandardTermState, liveDocs: Bits | null): SegmentDocsAndPositionsEnum {
    lassert(() => fieldInfo.getIndexOptions() === IndexOptions.DOCS_AND_FREQS_AND_POSITIONS);
    lassert(() => !fieldInfo.hasPayloads());

    this.liveDocs = liveDocs;

    // TODO: for full enum case (eg segment merging) this seek is unnecessary; maybe we can avoid in such cases
    this.freqIn.seek(termState.freqOffset);
    this.lazyProxPointer = termState.proxOffset;

    this.limit = termState.docFreq;
    lassert(() => this.limit > 0);

    this.ord = 0;
    this.doc = -1;
    this.accum = 0;
    this.position = 0;

    this.skipped = false;
    this.posPendingCount = 0;

    this.freqOffset = termState.freqOffset;
    this.proxOffset = termState.proxOffset;
    this.skipOffset = termState.skipOffset;

    return this;
  }

  nextDoc(): number {
    for (;;) {
      if (this.ord === this.limit) {
        return (this.doc = NO_MORE_DOCS);
      }

      this.ord++;

      // Decode next doc/freq pair
      const code = this.freqIn.readVInt();

      this.accum += code >>> 1; // shift off low bit
      if ((code & 1) !== 0) {
        // if low bit is set
        this.freq_ = 1; // freq is one
      } else {
        this.freq_ = this.freqIn.readVInt(); // else read freq
      }
      this.posPendingCount += this.freq_;

      if (this.liveDocs === null || this.liveDocs.get(this.accum)) {
        break;
      }
    }

    this.position = 0;

    return (this.doc = this.accum);
  }

  docID(): number {
    return this.doc;
  }

  freq(): number {
    return this.freq_;
  }

  advance(target: number): number {
    const r = this.reader;
    if (target - r.skipInterval >= this.doc && this.limit >= r.skipMinimum) {
      // There are enough docs in the posting to have skip data, and it isn't too close

      if (this.skipper === null) {
        // This is the first time this enum has ever been used for skipping -- do lazy init
        this.skipper = new Lucene40SkipListReader(this.freqIn.clone(), r.maxSkipLevels, r.skipInterval);
      }

      if (!this.skipped) {
        // This is the first time this posting has skipped, since reset() was called, so now we load the skip data for
        // this posting
        this.skipper.initSkip(this.freqOffset + this.skipOffset, this.freqOffset, this.proxOffset, this.limit, false, false);

        this.skipped = true;
      }

      const newOrd = this.skipper.skipTo(target);

      if (newOrd > this.ord) {
        // Skipper moved
        this.ord = newOrd;
        this.doc = this.accum = this.skipper.getDoc();
        this.freqIn.seek(this.skipper.getFreqPointer());
        this.lazyProxPointer = this.skipper.getProxPointer();
        this.posPendingCount = 0;
        this.position = 0;
      }
    }

    // Now, linear scan for the rest:
    do {
      this.nextDoc();
    } while (target > this.doc);

    return this.doc;
  }

  nextPosition(): number {
    if (this.lazyProxPointer !== -1) {
      this.proxIn.seek(this.lazyProxPointer);
      this.lazyProxPointer = -1;
    }

    // scan over any docs that were iterated without their positions
    if (this.posPendingCount > this.freq_) {
      this.position = 0;
      while (this.posPendingCount !== this.freq_) {
        if ((this.proxIn.readByte() & 0x80) === 0) {
          this.posPendingCount--;
        }
      }
    }

    this.position += this.proxIn.readVInt();

    this.posPendingCount--;

    lassert(
      () => this.posPendingCount >= 0,
      () => "nextPosition() was called too many times (more than freq() times) posPendingCount=" + this.posPendingCount,
    );

    return this.position;
  }

  startOffset(): number {
    return -1;
  }

  endOffset(): number {
    return -1;
  }

  /** Returns the payload at this position, or null if no payload was indexed. */
  getPayload(): BytesRef | null {
    return null;
  }

  cost(): number {
    return this.limit;
  }
}

// Decodes docs & positions & (payloads and/or offsets)
class SegmentFullPositionsEnum extends PostingsEnum {
  readonly startFreqIn: IndexInput;
  private readonly freqIn: IndexInput;
  private readonly proxIn: IndexInput;

  limit = 0; // number of docs in this posting
  ord = 0; // how many docs we've read
  doc = -1; // doc we last read
  accum = 0; // accumulator for doc deltas
  freq_ = 0; // freq we last read
  position = 0;

  liveDocs: Bits | null = null;

  freqOffset = 0;
  skipOffset = 0;
  proxOffset = 0;

  posPendingCount = 0;
  payloadLength = 0;
  payloadPending = false;

  skipped = false;
  skipper: Lucene40SkipListReader | null = null;
  private payload: BytesRefBuilder | null = null;
  private lazyProxPointer = 0;

  storePayloads = false;
  storeOffsets = false;

  offsetLength = 0;
  startOffset_ = 0;

  constructor(
    private readonly reader: Lucene40PostingsReader,
    freqIn: IndexInput,
    proxIn: IndexInput,
  ) {
    super();
    this.startFreqIn = freqIn;
    this.freqIn = freqIn.clone();
    this.proxIn = proxIn.clone();
  }

  resetEnum(fieldInfo: FieldInfo, termState: StandardTermState, liveDocs: Bits | null): SegmentFullPositionsEnum {
    this.storeOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
    this.storePayloads = fieldInfo.hasPayloads();
    lassert(() => fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS);
    lassert(() => this.storePayloads || this.storeOffsets);
    if (this.payload === null) {
      this.payload = new BytesRefBuilder();
    }

    this.liveDocs = liveDocs;

    // TODO: for full enum case (eg segment merging) this seek is unnecessary; maybe we can avoid in such cases
    this.freqIn.seek(termState.freqOffset);
    this.lazyProxPointer = termState.proxOffset;

    this.limit = termState.docFreq;
    this.ord = 0;
    this.doc = -1;
    this.accum = 0;
    this.position = 0;
    this.startOffset_ = 0;

    this.skipped = false;
    this.posPendingCount = 0;
    this.payloadPending = false;

    this.freqOffset = termState.freqOffset;
    this.proxOffset = termState.proxOffset;
    this.skipOffset = termState.skipOffset;

    return this;
  }

  nextDoc(): number {
    for (;;) {
      if (this.ord === this.limit) {
        return (this.doc = NO_MORE_DOCS);
      }

      this.ord++;

      // Decode next doc/freq pair
      const code = this.freqIn.readVInt();

      this.accum += code >>> 1; // shift off low bit
      if ((code & 1) !== 0) {
        // if low bit is set
        this.freq_ = 1; // freq is one
      } else {
        this.freq_ = this.freqIn.readVInt(); // else read freq
      }
      this.posPendingCount += this.freq_;

      if (this.liveDocs === null || this.liveDocs.get(this.accum)) {
        break;
      }
    }

    this.position = 0;
    this.startOffset_ = 0;

    return (this.doc = this.accum);
  }

  docID(): number {
    return this.doc;
  }

  freq(): number {
    return this.freq_;
  }

  advance(target: number): number {
    const r = this.reader;
    if (target - r.skipInterval >= this.doc && this.limit >= r.skipMinimum) {
      // There are enough docs in the posting to have skip data, and it isn't too close

      if (this.skipper === null) {
        // This is the first time this enum has ever been used for skipping -- do lazy init
        this.skipper = new Lucene40SkipListReader(this.freqIn.clone(), r.maxSkipLevels, r.skipInterval);
      }

      if (!this.skipped) {
        // This is the first time this posting has skipped, since reset() was called, so now we load the skip data for
        // this posting
        this.skipper.initSkip(this.freqOffset + this.skipOffset, this.freqOffset, this.proxOffset, this.limit, this.storePayloads, this.storeOffsets);

        this.skipped = true;
      }

      const newOrd = this.skipper.skipTo(target);

      if (newOrd > this.ord) {
        // Skipper moved
        this.ord = newOrd;
        this.doc = this.accum = this.skipper.getDoc();
        this.freqIn.seek(this.skipper.getFreqPointer());
        this.lazyProxPointer = this.skipper.getProxPointer();
        this.posPendingCount = 0;
        this.position = 0;
        this.startOffset_ = 0;
        this.payloadPending = false;
        this.payloadLength = this.skipper.getPayloadLength();
        this.offsetLength = this.skipper.getOffsetLength();
      }
    }

    // Now, linear scan for the rest:
    do {
      this.nextDoc();
    } while (target > this.doc);

    return this.doc;
  }

  nextPosition(): number {
    if (this.lazyProxPointer !== -1) {
      this.proxIn.seek(this.lazyProxPointer);
      this.lazyProxPointer = -1;
    }

    if (this.payloadPending && this.payloadLength > 0) {
      // payload of last position was never retrieved -- skip it
      this.proxIn.seek(this.proxIn.getFilePointer() + this.payloadLength);
      this.payloadPending = false;
    }

    // scan over any docs that were iterated without their positions
    while (this.posPendingCount > this.freq_) {
      const code = this.proxIn.readVInt();

      if (this.storePayloads) {
        if ((code & 1) !== 0) {
          // new payload length
          this.payloadLength = this.proxIn.readVInt();
          lassert(() => this.payloadLength >= 0);
        }
        lassert(() => this.payloadLength !== -1);
      }

      if (this.storeOffsets) {
        if ((this.proxIn.readVInt() & 1) !== 0) {
          // new offset length
          this.offsetLength = this.proxIn.readVInt();
        }
      }

      if (this.storePayloads) {
        this.proxIn.seek(this.proxIn.getFilePointer() + this.payloadLength);
      }

      this.posPendingCount--;
      this.position = 0;
      this.startOffset_ = 0;
      this.payloadPending = false;
    }

    // read next position
    if (this.payloadPending && this.payloadLength > 0) {
      // payload wasn't retrieved for last position
      this.proxIn.seek(this.proxIn.getFilePointer() + this.payloadLength);
    }

    let code = this.proxIn.readVInt();
    if (this.storePayloads) {
      if ((code & 1) !== 0) {
        // new payload length
        this.payloadLength = this.proxIn.readVInt();
        lassert(() => this.payloadLength >= 0);
      }
      lassert(() => this.payloadLength !== -1);

      this.payloadPending = true;
      code >>>= 1;
    }
    this.position += code;

    if (this.storeOffsets) {
      const offsetCode = this.proxIn.readVInt();
      if ((offsetCode & 1) !== 0) {
        // new offset length
        this.offsetLength = this.proxIn.readVInt();
      }
      this.startOffset_ += offsetCode >>> 1;
    }

    this.posPendingCount--;

    lassert(
      () => this.posPendingCount >= 0,
      () => "nextPosition() was called too many times (more than freq() times) posPendingCount=" + this.posPendingCount,
    );

    return this.position;
  }

  startOffset(): number {
    return this.storeOffsets ? this.startOffset_ : -1;
  }

  endOffset(): number {
    return this.storeOffsets ? this.startOffset_ + this.offsetLength : -1;
  }

  /** Returns the payload at this position, or null if no payload was indexed. */
  getPayload(): BytesRef | null {
    if (this.storePayloads) {
      if (this.payloadLength <= 0) {
        return null;
      }
      lassert(() => this.lazyProxPointer === -1);
      lassert(() => this.posPendingCount < this.freq_);

      if (this.payloadPending) {
        this.payload!.grow(this.payloadLength);

        this.proxIn.readBytes(this.payload!.bytes(), 0, this.payloadLength);
        this.payload!.setLength(this.payloadLength);
        this.payloadPending = false;
      }

      return this.payload!.get();
    } else {
      return null;
    }
  }

  cost(): number {
    return this.limit;
  }
}
