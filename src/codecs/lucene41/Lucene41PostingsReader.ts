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

// Port of org.apache.lucene.codecs.lucene41.Lucene41PostingsReader (Lucene 5.2.1 backward-codecs).
// Deviations: file pointers are numbers; the three inner enums (BlockDocsEnum, BlockPostingsEnum, EverythingEnum) are
// module-level classes that receive the reader; int[] buffers are Int32Array; BASE_RAM_BYTES_USED is the JVM-measured
// shallow size (32);

import { IllegalStateException } from "../../errors.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import { PostingsEnum } from "../../index/PostingsEnum.js";
import type { Directory } from "../../store/Directory.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import type { IOContext } from "../../store/IOContext.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { DocIdSetIterator } from "../../search/DocIdSetIterator.js";
import type { DataInput } from "../../store/DataInput.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { ArrayUtil } from "../../util/ArrayUtil.js";
import { lassert } from "../../util/assertions.js";
import type { Bits } from "../../util/Bits.js";
import { BytesRef } from "../../util/BytesRef.js";
import { IOUtils } from "../../util/IOUtils.js";
import type { BlockTermState } from "../BlockTermState.js";
import { CodecUtil } from "../CodecUtil.js";
import { PostingsReaderBase } from "../PostingsReaderBase.js";
import { ForUtil } from "./ForUtil.js";
import { IntBlockTermState } from "./IntBlockTermState.js";
import { Lucene41PostingsFormat } from "./Lucene41PostingsFormat.js";
import { Lucene41SkipReader } from "./Lucene41SkipReader.js";

const BLOCK_SIZE = 128; // Lucene41PostingsFormat.BLOCK_SIZE
const NO_MORE_DOCS = DocIdSetIterator.NO_MORE_DOCS;

/**
 * Lucene 4.1 postings format.
 * @deprecated only for reading old 4.x segments
 */
export class Lucene41PostingsReader extends PostingsReaderBase {
  private static readonly BASE_RAM_BYTES_USED = 32;

  /** @internal */ readonly docIn: IndexInput;
  /** @internal */ readonly posIn: IndexInput | null;
  /** @internal */ readonly payIn: IndexInput | null;

  /** @internal */ readonly forUtil!: ForUtil;
  private version = 0;

  /** Sole constructor. */
  constructor(dir: Directory, fieldInfos: FieldInfos, segmentInfo: SegmentInfo, ioContext: IOContext, segmentSuffix: string) {
    super();
    let success = false;
    let docIn: IndexInput | null = null;
    let posIn: IndexInput | null = null;
    let payIn: IndexInput | null = null;
    try {
      docIn = dir.openInput(IndexFileNames.segmentFileName(segmentInfo.name, segmentSuffix, Lucene41PostingsFormat.DOC_EXTENSION), ioContext);
      this.version = CodecUtil.checkHeader(docIn, Lucene41PostingsFormat.DOC_CODEC, Lucene41PostingsFormat.VERSION_START, Lucene41PostingsFormat.VERSION_CURRENT);
      (this as { forUtil: ForUtil }).forUtil = new ForUtil(docIn);

      if (this.version >= Lucene41PostingsFormat.VERSION_CHECKSUM) {
        // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least
        // verify proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap
        // and can detect some forms of corruption such as file truncation.
        CodecUtil.retrieveChecksum(docIn);
      }

      if (fieldInfos.hasProx()) {
        posIn = dir.openInput(IndexFileNames.segmentFileName(segmentInfo.name, segmentSuffix, Lucene41PostingsFormat.POS_EXTENSION), ioContext);
        CodecUtil.checkHeader(posIn, Lucene41PostingsFormat.POS_CODEC, this.version, this.version);

        if (this.version >= Lucene41PostingsFormat.VERSION_CHECKSUM) {
          CodecUtil.retrieveChecksum(posIn);
        }

        if (fieldInfos.hasPayloads() || fieldInfos.hasOffsets()) {
          payIn = dir.openInput(IndexFileNames.segmentFileName(segmentInfo.name, segmentSuffix, Lucene41PostingsFormat.PAY_EXTENSION), ioContext);
          CodecUtil.checkHeader(payIn, Lucene41PostingsFormat.PAY_CODEC, this.version, this.version);

          if (this.version >= Lucene41PostingsFormat.VERSION_CHECKSUM) {
            CodecUtil.retrieveChecksum(payIn);
          }
        }
      }

      this.docIn = docIn;
      this.posIn = posIn;
      this.payIn = payIn;
      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(docIn, posIn, payIn);
      }
    }
  }

  init(termsIn: IndexInput, _state: SegmentReadState): void {
    // Make sure we are talking to the matching postings writer
    CodecUtil.checkHeader(termsIn, Lucene41PostingsFormat.TERMS_CODEC, Lucene41PostingsFormat.VERSION_START, Lucene41PostingsFormat.VERSION_CURRENT);
    const indexBlockSize = termsIn.readVInt();
    if (indexBlockSize !== BLOCK_SIZE) {
      throw new IllegalStateException("index-time BLOCK_SIZE (" + indexBlockSize + ") != read-time BLOCK_SIZE (" + BLOCK_SIZE + ")");
    }
  }

  /** Read values that have been written using variable-length encoding instead of bit-packing. */
  static readVIntBlock(docIn: IndexInput, docBuffer: Int32Array, freqBuffer: Int32Array, num: number, indexHasFreq: boolean): void {
    if (indexHasFreq) {
      for (let i = 0; i < num; i++) {
        const code = docIn.readVInt();
        docBuffer[i] = code >>> 1;
        if ((code & 1) !== 0) {
          freqBuffer[i] = 1;
        } else {
          freqBuffer[i] = docIn.readVInt();
        }
      }
    } else {
      for (let i = 0; i < num; i++) {
        docBuffer[i] = docIn.readVInt();
      }
    }
  }

  newTermState(): BlockTermState {
    return new IntBlockTermState();
  }

  close(): void {
    IOUtils.close(this.docIn ?? null, this.posIn, this.payIn);
  }

  decodeTerm(longs: number[], input: DataInput, fieldInfo: FieldInfo, _termState: BlockTermState, absolute: boolean): void {
    const termState = _termState as IntBlockTermState;
    const fieldHasPositions = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
    const fieldHasOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
    const fieldHasPayloads = fieldInfo.hasPayloads();

    if (absolute) {
      termState.docStartFP = 0;
      termState.posStartFP = 0;
      termState.payStartFP = 0;
    }

    if (this.version < Lucene41PostingsFormat.VERSION_META_ARRAY) {
      // backward compatibility
      this.decodeTermOld(input, fieldInfo, termState);
      return;
    }
    termState.docStartFP += longs[0]!;
    if (fieldHasPositions) {
      termState.posStartFP += longs[1]!;
      if (fieldHasOffsets || fieldHasPayloads) {
        termState.payStartFP += longs[2]!;
      }
    }
    if (termState.docFreq === 1) {
      termState.singletonDocID = input.readVInt();
    } else {
      termState.singletonDocID = -1;
    }
    if (fieldHasPositions) {
      if (termState.totalTermFreq > BLOCK_SIZE) {
        termState.lastPosBlockOffset = Number(input.readVLong());
      } else {
        termState.lastPosBlockOffset = -1;
      }
    }
    if (termState.docFreq > BLOCK_SIZE) {
      termState.skipOffset = Number(input.readVLong());
    } else {
      termState.skipOffset = -1;
    }
  }

  private decodeTermOld(input: DataInput, fieldInfo: FieldInfo, termState: IntBlockTermState): void {
    const fieldHasPositions = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
    const fieldHasOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
    const fieldHasPayloads = fieldInfo.hasPayloads();
    if (termState.docFreq === 1) {
      termState.singletonDocID = input.readVInt();
    } else {
      termState.singletonDocID = -1;
      termState.docStartFP += Number(input.readVLong());
    }
    if (fieldHasPositions) {
      termState.posStartFP += Number(input.readVLong());
      if (termState.totalTermFreq > BLOCK_SIZE) {
        termState.lastPosBlockOffset = Number(input.readVLong());
      } else {
        termState.lastPosBlockOffset = -1;
      }
      if ((fieldHasPayloads || fieldHasOffsets) && termState.totalTermFreq >= BLOCK_SIZE) {
        termState.payStartFP += Number(input.readVLong());
      }
    }
    if (termState.docFreq > BLOCK_SIZE) {
      termState.skipOffset = Number(input.readVLong());
    } else {
      termState.skipOffset = -1;
    }
  }

  postings(fieldInfo: FieldInfo, termState: BlockTermState, liveDocs: Bits | null, reuse: PostingsEnum | null, flags: number): PostingsEnum {
    const hasPositions = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
    if (PostingsEnum.featureRequested(flags, PostingsEnum.POSITIONS) && hasPositions) {
      return this.fullPostings(fieldInfo, termState, liveDocs, reuse, flags);
    }

    let docsEnum: BlockDocsEnum;
    if (reuse instanceof BlockDocsEnum) {
      docsEnum = reuse;
      if (!docsEnum.canReuse(this.docIn, fieldInfo)) {
        docsEnum = new BlockDocsEnum(this, fieldInfo);
      }
    } else {
      docsEnum = new BlockDocsEnum(this, fieldInfo);
    }
    return docsEnum.reset(liveDocs, termState as IntBlockTermState, flags);
  }

  // TODO: specialize to liveDocs vs not

  private fullPostings(fieldInfo: FieldInfo, termState: BlockTermState, liveDocs: Bits | null, reuse: PostingsEnum | null, flags: number): PostingsEnum {
    const indexHasOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
    const indexHasPayloads = fieldInfo.hasPayloads();

    // NOTE: Java uses raw bit tests here (flags & OFFSETS) == 0, not featureRequested
    if ((!indexHasOffsets || (flags & PostingsEnum.OFFSETS) === 0) && (!indexHasPayloads || (flags & PostingsEnum.PAYLOADS) === 0)) {
      let docsAndPositionsEnum: BlockPostingsEnum;
      if (reuse instanceof BlockPostingsEnum) {
        docsAndPositionsEnum = reuse;
        if (!docsAndPositionsEnum.canReuse(this.docIn, fieldInfo)) {
          docsAndPositionsEnum = new BlockPostingsEnum(this, fieldInfo);
        }
      } else {
        docsAndPositionsEnum = new BlockPostingsEnum(this, fieldInfo);
      }
      return docsAndPositionsEnum.reset(liveDocs, termState as IntBlockTermState);
    } else {
      let everythingEnum: EverythingEnum;
      if (reuse instanceof EverythingEnum) {
        everythingEnum = reuse;
        if (!everythingEnum.canReuse(this.docIn, fieldInfo)) {
          everythingEnum = new EverythingEnum(this, fieldInfo);
        }
      } else {
        everythingEnum = new EverythingEnum(this, fieldInfo);
      }
      return everythingEnum.reset(liveDocs, termState as IntBlockTermState, flags);
    }
  }

  ramBytesUsed(): number {
    return Lucene41PostingsReader.BASE_RAM_BYTES_USED;
  }

  getChildResources(): readonly Accountable[] {
    return [];
  }

  checkIntegrity(): void {
    if (this.version >= Lucene41PostingsFormat.VERSION_CHECKSUM) {
      if (this.docIn !== null) {
        CodecUtil.checksumEntireFile(this.docIn);
      }
      if (this.posIn !== null) {
        CodecUtil.checksumEntireFile(this.posIn);
      }
      if (this.payIn !== null) {
        CodecUtil.checksumEntireFile(this.payIn);
      }
    }
  }

  override toString(): string {
    return this.constructor.name + "(positions=" + (this.posIn !== null) + ",payloads=" + (this.payIn !== null) + ")";
  }
}

const MAX_DATA_SIZE = ForUtil.MAX_DATA_SIZE;
const MAX_ENCODED_SIZE = ForUtil.MAX_ENCODED_SIZE;
const MAX_SKIP_LEVELS = 10; // Lucene41PostingsFormat.maxSkipLevels

class BlockDocsEnum extends PostingsEnum {
  private readonly encoded: Uint8Array;

  private readonly docDeltaBuffer = new Int32Array(MAX_DATA_SIZE);
  private readonly freqBuffer = new Int32Array(MAX_DATA_SIZE);

  private docBufferUpto = 0;

  private skipper: Lucene41SkipReader | null = null;
  private skipped = false;

  readonly startDocIn: IndexInput;

  docIn: IndexInput | null;
  readonly indexHasFreq: boolean;
  readonly indexHasPos: boolean;
  readonly indexHasOffsets: boolean;
  readonly indexHasPayloads: boolean;

  private docFreq = 0; // number of docs in this posting list
  private totalTermFreq = 0; // sum of freqs in this posting list (or docFreq when omitted)
  private docUpto = 0; // how many docs we've read
  private doc = 0; // doc we last read
  private accum = 0; // accumulator for doc deltas
  private freq_ = 0; // freq we last read

  // Where this term's postings start in the .doc file:
  private docTermStartFP = 0;

  // Where this term's skip data starts (after docTermStartFP) in the .doc file (or -1 if there is no skip data for this term):
  private skipOffset = 0;

  // docID for next skip point, we won't use skipper if target docID is not larger than this
  private nextSkipDoc = 0;

  private liveDocs: Bits | null = null;

  private needsFreq = false; // true if the caller actually needs frequencies
  private singletonDocID = 0; // docid when there is a single pulsed posting, otherwise -1

  constructor(private readonly reader: Lucene41PostingsReader, fieldInfo: FieldInfo) {
    super();
    this.startDocIn = reader.docIn;
    this.docIn = null;
    this.indexHasFreq = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS;
    this.indexHasPos = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
    this.indexHasOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
    this.indexHasPayloads = fieldInfo.hasPayloads();
    this.encoded = new Uint8Array(MAX_ENCODED_SIZE);
  }

  canReuse(docIn: IndexInput, fieldInfo: FieldInfo): boolean {
    return (
      docIn === this.startDocIn &&
      this.indexHasFreq === fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS &&
      this.indexHasPos === fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS &&
      this.indexHasPayloads === fieldInfo.hasPayloads()
    );
  }

  reset(liveDocs: Bits | null, termState: IntBlockTermState, flags: number): PostingsEnum {
    this.liveDocs = liveDocs;

    this.docFreq = termState.docFreq;
    this.totalTermFreq = this.indexHasFreq ? termState.totalTermFreq : this.docFreq;
    this.docTermStartFP = termState.docStartFP;
    this.skipOffset = termState.skipOffset;
    this.singletonDocID = termState.singletonDocID;
    if (this.docFreq > 1) {
      if (this.docIn === null) {
        // lazy init
        this.docIn = this.startDocIn.clone();
      }
      this.docIn.seek(this.docTermStartFP);
    }

    this.doc = -1;
    this.needsFreq = (flags & PostingsEnum.FREQS) !== 0;
    if (this.indexHasFreq === false || this.needsFreq === false) {
      this.freqBuffer.fill(1);
    }
    this.accum = 0;
    this.docUpto = 0;
    this.nextSkipDoc = BLOCK_SIZE - 1; // we won't skip if target is found in first block
    this.docBufferUpto = BLOCK_SIZE;
    this.skipped = false;
    return this;
  }

  freq(): number {
    return this.freq_;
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

  docID(): number {
    return this.doc;
  }

  private refillDocs(): void {
    const left = this.docFreq - this.docUpto;
    lassert(() => left > 0);

    if (left >= BLOCK_SIZE) {
      this.reader.forUtil.readBlock(this.docIn!, this.encoded, this.docDeltaBuffer);

      if (this.indexHasFreq) {
        if (this.needsFreq) {
          this.reader.forUtil.readBlock(this.docIn!, this.encoded, this.freqBuffer);
        } else {
          this.reader.forUtil.skipBlock(this.docIn!); // skip over freqs
        }
      }
    } else if (this.docFreq === 1) {
      this.docDeltaBuffer[0] = this.singletonDocID;
      this.freqBuffer[0] = this.totalTermFreq | 0;
    } else {
      // Read vInts:
      Lucene41PostingsReader.readVIntBlock(this.docIn!, this.docDeltaBuffer, this.freqBuffer, left, this.indexHasFreq);
    }
    this.docBufferUpto = 0;
  }

  nextDoc(): number {
    for (;;) {
      if (this.docUpto === this.docFreq) {
        return (this.doc = NO_MORE_DOCS);
      }
      if (this.docBufferUpto === BLOCK_SIZE) {
        this.refillDocs();
      }

      this.accum += this.docDeltaBuffer[this.docBufferUpto]!;
      this.docUpto++;

      if (this.liveDocs === null || this.liveDocs.get(this.accum)) {
        this.doc = this.accum;
        this.freq_ = this.freqBuffer[this.docBufferUpto]!;
        this.docBufferUpto++;
        return this.doc;
      }
      this.docBufferUpto++;
    }
  }

  advance(target: number): number {
    // TODO: make frq block load lazy/skippable

    // current skip docID < docIDs generated from current buffer <= next skip docID
    // we don't need to skip if target is buffered already
    if (this.docFreq > BLOCK_SIZE && target > this.nextSkipDoc) {
      if (this.skipper === null) {
        // Lazy init: first time this enum has ever been used for skipping
        this.skipper = new Lucene41SkipReader(this.docIn!.clone(), MAX_SKIP_LEVELS, BLOCK_SIZE, this.indexHasPos, this.indexHasOffsets, this.indexHasPayloads);
      }

      if (!this.skipped) {
        lassert(() => this.skipOffset !== -1);
        // This is the first time this enum has skipped since reset() was called; load the skip data:
        this.skipper.initSkip(this.docTermStartFP + this.skipOffset, this.docTermStartFP, 0, 0, this.docFreq);
        this.skipped = true;
      }

      // always plus one to fix the result, since skip position in Lucene41SkipReader is a little different from MultiLevelSkipListReader
      const newDocUpto = this.skipper.skipTo(target) + 1;

      if (newDocUpto > this.docUpto) {
        // Skipper moved
        lassert(() => newDocUpto % BLOCK_SIZE === 0, () => "got " + newDocUpto);
        this.docUpto = newDocUpto;

        // Force to read next block
        this.docBufferUpto = BLOCK_SIZE;
        this.accum = this.skipper.getDoc(); // actually, this is just lastSkipEntry
        this.docIn!.seek(this.skipper.getDocPointer()); // now point to the block we want to search
      }
      // next time we call advance, this is used to foresee whether skipper is necessary.
      this.nextSkipDoc = this.skipper.getNextSkipDoc();
    }
    if (this.docUpto === this.docFreq) {
      return (this.doc = NO_MORE_DOCS);
    }
    if (this.docBufferUpto === BLOCK_SIZE) {
      this.refillDocs();
    }

    // Now scan... this is an inlined/pared down version of nextDoc():
    for (;;) {
      this.accum += this.docDeltaBuffer[this.docBufferUpto]!;
      this.docUpto++;

      if (this.accum >= target) {
        break;
      }
      this.docBufferUpto++;
      if (this.docUpto === this.docFreq) {
        return (this.doc = NO_MORE_DOCS);
      }
    }

    if (this.liveDocs === null || this.liveDocs.get(this.accum)) {
      this.freq_ = this.freqBuffer[this.docBufferUpto]!;
      this.docBufferUpto++;
      return (this.doc = this.accum);
    } else {
      this.docBufferUpto++;
      return this.nextDoc();
    }
  }

  cost(): number {
    return this.docFreq;
  }
}

class BlockPostingsEnum extends PostingsEnum {
  private readonly encoded: Uint8Array;

  private readonly docDeltaBuffer = new Int32Array(MAX_DATA_SIZE);
  private readonly freqBuffer = new Int32Array(MAX_DATA_SIZE);
  private readonly posDeltaBuffer = new Int32Array(MAX_DATA_SIZE);

  private docBufferUpto = 0;
  private posBufferUpto = 0;

  private skipper: Lucene41SkipReader | null = null;
  private skipped = false;

  readonly startDocIn: IndexInput;

  docIn: IndexInput | null;
  readonly posIn: IndexInput;

  readonly indexHasOffsets: boolean;
  readonly indexHasPayloads: boolean;

  private docFreq = 0; // number of docs in this posting list
  private totalTermFreq = 0; // number of positions in this posting list
  private docUpto = 0; // how many docs we've read
  private doc = 0; // doc we last read
  private accum = 0; // accumulator for doc deltas
  private freq_ = 0; // freq we last read
  private position = 0; // current position

  // how many positions "behind" we are; nextPosition must skip these to "catch up":
  private posPendingCount = 0;

  // Lazy pos seek: if != -1 then we must seek to this FP before reading positions:
  private posPendingFP = 0;

  // Where this term's postings start in the .doc file:
  private docTermStartFP = 0;

  // Where this term's postings start in the .pos file:
  private posTermStartFP = 0;

  // Where this term's payloads/offsets start in the .pay file:
  private payTermStartFP = 0;

  // File pointer where the last (vInt encoded) pos delta block is. We need this to know whether to bulk decode vs vInt decode the block:
  private lastPosBlockFP = 0;

  // Where this term's skip data starts (after docTermStartFP) in the .doc file (or -1 if there is no skip data for this term):
  private skipOffset = 0;

  private nextSkipDoc = 0;

  private liveDocs: Bits | null = null;
  private singletonDocID = 0; // docid when there is a single pulsed posting, otherwise -1

  constructor(private readonly reader: Lucene41PostingsReader, fieldInfo: FieldInfo) {
    super();
    this.startDocIn = reader.docIn;
    this.docIn = null;
    this.posIn = reader.posIn!.clone();
    this.encoded = new Uint8Array(MAX_ENCODED_SIZE);
    this.indexHasOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
    this.indexHasPayloads = fieldInfo.hasPayloads();
  }

  canReuse(docIn: IndexInput, fieldInfo: FieldInfo): boolean {
    return (
      docIn === this.startDocIn &&
      this.indexHasOffsets === fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS &&
      this.indexHasPayloads === fieldInfo.hasPayloads()
    );
  }

  reset(liveDocs: Bits | null, termState: IntBlockTermState): PostingsEnum {
    this.liveDocs = liveDocs;

    this.docFreq = termState.docFreq;
    this.docTermStartFP = termState.docStartFP;
    this.posTermStartFP = termState.posStartFP;
    this.payTermStartFP = termState.payStartFP;
    this.skipOffset = termState.skipOffset;
    this.totalTermFreq = termState.totalTermFreq;
    this.singletonDocID = termState.singletonDocID;
    if (this.docFreq > 1) {
      if (this.docIn === null) {
        // lazy init
        this.docIn = this.startDocIn.clone();
      }
      this.docIn.seek(this.docTermStartFP);
    }
    this.posPendingFP = this.posTermStartFP;
    this.posPendingCount = 0;
    if (termState.totalTermFreq < BLOCK_SIZE) {
      this.lastPosBlockFP = this.posTermStartFP;
    } else if (termState.totalTermFreq === BLOCK_SIZE) {
      this.lastPosBlockFP = -1;
    } else {
      this.lastPosBlockFP = this.posTermStartFP + termState.lastPosBlockOffset;
    }

    this.doc = -1;
    this.accum = 0;
    this.docUpto = 0;
    if (this.docFreq > BLOCK_SIZE) {
      this.nextSkipDoc = BLOCK_SIZE - 1; // we won't skip if target is found in first block
    } else {
      this.nextSkipDoc = NO_MORE_DOCS; // not enough docs for skipping
    }
    this.docBufferUpto = BLOCK_SIZE;
    this.skipped = false;
    return this;
  }

  freq(): number {
    return this.freq_;
  }

  docID(): number {
    return this.doc;
  }

  private refillDocs(): void {
    const left = this.docFreq - this.docUpto;
    lassert(() => left > 0);

    if (left >= BLOCK_SIZE) {
      this.reader.forUtil.readBlock(this.docIn!, this.encoded, this.docDeltaBuffer);
      this.reader.forUtil.readBlock(this.docIn!, this.encoded, this.freqBuffer);
    } else if (this.docFreq === 1) {
      this.docDeltaBuffer[0] = this.singletonDocID;
      this.freqBuffer[0] = this.totalTermFreq | 0;
    } else {
      // Read vInts:
      Lucene41PostingsReader.readVIntBlock(this.docIn!, this.docDeltaBuffer, this.freqBuffer, left, true);
    }
    this.docBufferUpto = 0;
  }

  private refillPositions(): void {
    if (this.posIn.getFilePointer() === this.lastPosBlockFP) {
      const count = this.totalTermFreq % BLOCK_SIZE;
      let payloadLength = 0;
      for (let i = 0; i < count; i++) {
        const code = this.posIn.readVInt();
        if (this.indexHasPayloads) {
          if ((code & 1) !== 0) {
            payloadLength = this.posIn.readVInt();
          }
          this.posDeltaBuffer[i] = code >>> 1;
          if (payloadLength !== 0) {
            this.posIn.seek(this.posIn.getFilePointer() + payloadLength);
          }
        } else {
          this.posDeltaBuffer[i] = code;
        }
        if (this.indexHasOffsets) {
          if ((this.posIn.readVInt() & 1) !== 0) {
            // offset length changed
            this.posIn.readVInt();
          }
        }
      }
    } else {
      this.reader.forUtil.readBlock(this.posIn, this.encoded, this.posDeltaBuffer);
    }
  }

  nextDoc(): number {
    for (;;) {
      if (this.docUpto === this.docFreq) {
        return (this.doc = NO_MORE_DOCS);
      }
      if (this.docBufferUpto === BLOCK_SIZE) {
        this.refillDocs();
      }

      this.accum += this.docDeltaBuffer[this.docBufferUpto]!;
      this.freq_ = this.freqBuffer[this.docBufferUpto]!;
      this.posPendingCount += this.freq_;
      this.docBufferUpto++;
      this.docUpto++;

      if (this.liveDocs === null || this.liveDocs.get(this.accum)) {
        this.doc = this.accum;
        this.position = 0;
        return this.doc;
      }
    }
  }

  advance(target: number): number {
    // TODO: make frq block load lazy/skippable

    if (target > this.nextSkipDoc) {
      if (this.skipper === null) {
        // Lazy init: first time this enum has ever been used for skipping
        this.skipper = new Lucene41SkipReader(this.docIn!.clone(), MAX_SKIP_LEVELS, BLOCK_SIZE, true, this.indexHasOffsets, this.indexHasPayloads);
      }

      if (!this.skipped) {
        lassert(() => this.skipOffset !== -1);
        // This is the first time this enum has skipped since reset() was called; load the skip data:
        this.skipper.initSkip(this.docTermStartFP + this.skipOffset, this.docTermStartFP, this.posTermStartFP, this.payTermStartFP, this.docFreq);
        this.skipped = true;
      }

      const newDocUpto = this.skipper.skipTo(target) + 1;

      if (newDocUpto > this.docUpto) {
        // Skipper moved
        lassert(() => newDocUpto % BLOCK_SIZE === 0, () => "got " + newDocUpto);
        this.docUpto = newDocUpto;

        // Force to read next block
        this.docBufferUpto = BLOCK_SIZE;
        this.accum = this.skipper.getDoc();
        this.docIn!.seek(this.skipper.getDocPointer());
        this.posPendingFP = this.skipper.getPosPointer();
        this.posPendingCount = this.skipper.getPosBufferUpto();
      }
      this.nextSkipDoc = this.skipper.getNextSkipDoc();
    }
    if (this.docUpto === this.docFreq) {
      return (this.doc = NO_MORE_DOCS);
    }
    if (this.docBufferUpto === BLOCK_SIZE) {
      this.refillDocs();
    }

    // Now scan... this is an inlined/pared down version of nextDoc():
    for (;;) {
      this.accum += this.docDeltaBuffer[this.docBufferUpto]!;
      this.freq_ = this.freqBuffer[this.docBufferUpto]!;
      this.posPendingCount += this.freq_;
      this.docBufferUpto++;
      this.docUpto++;

      if (this.accum >= target) {
        break;
      }
      if (this.docUpto === this.docFreq) {
        return (this.doc = NO_MORE_DOCS);
      }
    }

    if (this.liveDocs === null || this.liveDocs.get(this.accum)) {
      this.position = 0;
      return (this.doc = this.accum);
    } else {
      return this.nextDoc();
    }
  }

  // TODO: in theory we could avoid loading frq block when not needed, ie, use skip data to load how far to seek the
  // pos pointer ... instead of having to load frq blocks only to sum up how many positions to skip
  private skipPositions(): void {
    // Skip positions now:
    let toSkip = this.posPendingCount - this.freq_;

    const leftInBlock = BLOCK_SIZE - this.posBufferUpto;
    if (toSkip < leftInBlock) {
      this.posBufferUpto += toSkip;
    } else {
      toSkip -= leftInBlock;
      while (toSkip >= BLOCK_SIZE) {
        lassert(() => this.posIn.getFilePointer() !== this.lastPosBlockFP);
        this.reader.forUtil.skipBlock(this.posIn);
        toSkip -= BLOCK_SIZE;
      }
      this.refillPositions();
      this.posBufferUpto = toSkip;
    }

    this.position = 0;
  }

  nextPosition(): number {
    lassert(() => this.posPendingCount > 0);

    if (this.posPendingFP !== -1) {
      this.posIn.seek(this.posPendingFP);
      this.posPendingFP = -1;

      // Force buffer refill:
      this.posBufferUpto = BLOCK_SIZE;
    }

    if (this.posPendingCount > this.freq_) {
      this.skipPositions();
      this.posPendingCount = this.freq_;
    }

    if (this.posBufferUpto === BLOCK_SIZE) {
      this.refillPositions();
      this.posBufferUpto = 0;
    }
    this.position += this.posDeltaBuffer[this.posBufferUpto++]!;
    this.posPendingCount--;
    return this.position;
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

  cost(): number {
    return this.docFreq;
  }
}

// Also handles payloads + offsets
class EverythingEnum extends PostingsEnum {
  private readonly encoded: Uint8Array;

  private readonly docDeltaBuffer = new Int32Array(MAX_DATA_SIZE);
  private readonly freqBuffer = new Int32Array(MAX_DATA_SIZE);
  private readonly posDeltaBuffer = new Int32Array(MAX_DATA_SIZE);

  private readonly payloadLengthBuffer: Int32Array | null;
  private readonly offsetStartDeltaBuffer: Int32Array | null;
  private readonly offsetLengthBuffer: Int32Array | null;

  private payloadBytes: Uint8Array | null;
  private payloadByteUpto = 0;
  private payloadLength = 0;

  private lastStartOffset = 0;
  private startOffset_ = 0;
  private endOffset_ = 0;

  private docBufferUpto = 0;
  private posBufferUpto = 0;

  private skipper: Lucene41SkipReader | null = null;
  private skipped = false;

  readonly startDocIn: IndexInput;

  docIn: IndexInput | null;
  readonly posIn: IndexInput;
  readonly payIn: IndexInput;
  readonly payload: BytesRef | null;

  readonly indexHasOffsets: boolean;
  readonly indexHasPayloads: boolean;

  private docFreq = 0; // number of docs in this posting list
  private totalTermFreq = 0; // number of positions in this posting list
  private docUpto = 0; // how many docs we've read
  private doc = 0; // doc we last read
  private accum = 0; // accumulator for doc deltas
  private freq_ = 0; // freq we last read
  private position = 0; // current position

  // how many positions "behind" we are; nextPosition must skip these to "catch up":
  private posPendingCount = 0;

  // Lazy pos seek: if != -1 then we must seek to this FP before reading positions:
  private posPendingFP = 0;

  // Lazy pay seek: if != -1 then we must seek to this FP before reading payloads/offsets:
  private payPendingFP = 0;

  // Where this term's postings start in the .doc file:
  private docTermStartFP = 0;

  // Where this term's postings start in the .pos file:
  private posTermStartFP = 0;

  // Where this term's payloads/offsets start in the .pay file:
  private payTermStartFP = 0;

  // File pointer where the last (vInt encoded) pos delta block is. We need this to know whether to bulk decode vs vInt decode the block:
  private lastPosBlockFP = 0;

  // Where this term's skip data starts (after docTermStartFP) in the .doc file (or -1 if there is no skip data for this term):
  private skipOffset = 0;

  private nextSkipDoc = 0;

  private liveDocs: Bits | null = null;

  private needsOffsets = false; // true if we actually need offsets
  private needsPayloads = false; // true if we actually need payloads
  private singletonDocID = 0; // docid when there is a single pulsed posting, otherwise -1

  constructor(private readonly reader: Lucene41PostingsReader, fieldInfo: FieldInfo) {
    super();
    this.startDocIn = reader.docIn;
    this.docIn = null;
    this.posIn = reader.posIn!.clone();
    this.payIn = reader.payIn!.clone();
    this.encoded = new Uint8Array(MAX_ENCODED_SIZE);
    this.indexHasOffsets = fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
    if (this.indexHasOffsets) {
      this.offsetStartDeltaBuffer = new Int32Array(MAX_DATA_SIZE);
      this.offsetLengthBuffer = new Int32Array(MAX_DATA_SIZE);
    } else {
      this.offsetStartDeltaBuffer = null;
      this.offsetLengthBuffer = null;
      this.startOffset_ = -1;
      this.endOffset_ = -1;
    }

    this.indexHasPayloads = fieldInfo.hasPayloads();
    if (this.indexHasPayloads) {
      this.payloadLengthBuffer = new Int32Array(MAX_DATA_SIZE);
      this.payloadBytes = new Uint8Array(128);
      this.payload = new BytesRef();
    } else {
      this.payloadLengthBuffer = null;
      this.payloadBytes = null;
      this.payload = null;
    }
  }

  canReuse(docIn: IndexInput, fieldInfo: FieldInfo): boolean {
    return (
      docIn === this.startDocIn &&
      this.indexHasOffsets === fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS &&
      this.indexHasPayloads === fieldInfo.hasPayloads()
    );
  }

  reset(liveDocs: Bits | null, termState: IntBlockTermState, flags: number): EverythingEnum {
    this.liveDocs = liveDocs;

    this.docFreq = termState.docFreq;
    this.docTermStartFP = termState.docStartFP;
    this.posTermStartFP = termState.posStartFP;
    this.payTermStartFP = termState.payStartFP;
    this.skipOffset = termState.skipOffset;
    this.totalTermFreq = termState.totalTermFreq;
    this.singletonDocID = termState.singletonDocID;
    if (this.docFreq > 1) {
      if (this.docIn === null) {
        // lazy init
        this.docIn = this.startDocIn.clone();
      }
      this.docIn.seek(this.docTermStartFP);
    }
    this.posPendingFP = this.posTermStartFP;
    this.payPendingFP = this.payTermStartFP;
    this.posPendingCount = 0;
    if (termState.totalTermFreq < BLOCK_SIZE) {
      this.lastPosBlockFP = this.posTermStartFP;
    } else if (termState.totalTermFreq === BLOCK_SIZE) {
      this.lastPosBlockFP = -1;
    } else {
      this.lastPosBlockFP = this.posTermStartFP + termState.lastPosBlockOffset;
    }

    this.needsOffsets = (flags & PostingsEnum.OFFSETS) !== 0;
    this.needsPayloads = (flags & PostingsEnum.PAYLOADS) !== 0;

    this.doc = -1;
    this.accum = 0;
    this.docUpto = 0;
    if (this.docFreq > BLOCK_SIZE) {
      this.nextSkipDoc = BLOCK_SIZE - 1; // we won't skip if target is found in first block
    } else {
      this.nextSkipDoc = NO_MORE_DOCS; // not enough docs for skipping
    }
    this.docBufferUpto = BLOCK_SIZE;
    this.skipped = false;
    return this;
  }

  freq(): number {
    return this.freq_;
  }

  docID(): number {
    return this.doc;
  }

  private refillDocs(): void {
    const left = this.docFreq - this.docUpto;
    lassert(() => left > 0);

    if (left >= BLOCK_SIZE) {
      this.reader.forUtil.readBlock(this.docIn!, this.encoded, this.docDeltaBuffer);
      this.reader.forUtil.readBlock(this.docIn!, this.encoded, this.freqBuffer);
    } else if (this.docFreq === 1) {
      this.docDeltaBuffer[0] = this.singletonDocID;
      this.freqBuffer[0] = this.totalTermFreq | 0;
    } else {
      Lucene41PostingsReader.readVIntBlock(this.docIn!, this.docDeltaBuffer, this.freqBuffer, left, true);
    }
    this.docBufferUpto = 0;
  }

  private refillPositions(): void {
    if (this.posIn.getFilePointer() === this.lastPosBlockFP) {
      const count = this.totalTermFreq % BLOCK_SIZE;
      let payloadLength = 0;
      let offsetLength = 0;
      this.payloadByteUpto = 0;
      for (let i = 0; i < count; i++) {
        const code = this.posIn.readVInt();
        if (this.indexHasPayloads) {
          if ((code & 1) !== 0) {
            payloadLength = this.posIn.readVInt();
          }
          this.payloadLengthBuffer![i] = payloadLength;
          this.posDeltaBuffer[i] = code >>> 1;
          if (payloadLength !== 0) {
            if (this.payloadByteUpto + payloadLength > this.payloadBytes!.length) {
              this.payloadBytes = ArrayUtil.grow(this.payloadBytes!, this.payloadByteUpto + payloadLength);
            }
            this.posIn.readBytes(this.payloadBytes!, this.payloadByteUpto, payloadLength);
            this.payloadByteUpto += payloadLength;
          }
        } else {
          this.posDeltaBuffer[i] = code;
        }

        if (this.indexHasOffsets) {
          const deltaCode = this.posIn.readVInt();
          if ((deltaCode & 1) !== 0) {
            offsetLength = this.posIn.readVInt();
          }
          this.offsetStartDeltaBuffer![i] = deltaCode >>> 1;
          this.offsetLengthBuffer![i] = offsetLength;
        }
      }
      this.payloadByteUpto = 0;
    } else {
      this.reader.forUtil.readBlock(this.posIn, this.encoded, this.posDeltaBuffer);

      if (this.indexHasPayloads) {
        if (this.needsPayloads) {
          this.reader.forUtil.readBlock(this.payIn, this.encoded, this.payloadLengthBuffer!);
          const numBytes = this.payIn.readVInt();

          if (numBytes > this.payloadBytes!.length) {
            this.payloadBytes = ArrayUtil.grow(this.payloadBytes!, numBytes);
          }
          this.payIn.readBytes(this.payloadBytes!, 0, numBytes);
        } else {
          // this works, because when writing a vint block we always force the first length to be written
          this.reader.forUtil.skipBlock(this.payIn); // skip over lengths
          const numBytes = this.payIn.readVInt(); // read length of payloadBytes
          this.payIn.seek(this.payIn.getFilePointer() + numBytes); // skip over payloadBytes
        }
        this.payloadByteUpto = 0;
      }

      if (this.indexHasOffsets) {
        if (this.needsOffsets) {
          this.reader.forUtil.readBlock(this.payIn, this.encoded, this.offsetStartDeltaBuffer!);
          this.reader.forUtil.readBlock(this.payIn, this.encoded, this.offsetLengthBuffer!);
        } else {
          // this works, because when writing a vint block we always force the first length to be written
          this.reader.forUtil.skipBlock(this.payIn); // skip over starts
          this.reader.forUtil.skipBlock(this.payIn); // skip over lengths
        }
      }
    }
  }

  nextDoc(): number {
    for (;;) {
      if (this.docUpto === this.docFreq) {
        return (this.doc = NO_MORE_DOCS);
      }
      if (this.docBufferUpto === BLOCK_SIZE) {
        this.refillDocs();
      }

      this.accum += this.docDeltaBuffer[this.docBufferUpto]!;
      this.freq_ = this.freqBuffer[this.docBufferUpto]!;
      this.posPendingCount += this.freq_;
      this.docBufferUpto++;
      this.docUpto++;

      if (this.liveDocs === null || this.liveDocs.get(this.accum)) {
        this.doc = this.accum;
        this.position = 0;
        this.lastStartOffset = 0;
        return this.doc;
      }
    }
  }

  advance(target: number): number {
    // TODO: make frq block load lazy/skippable

    if (target > this.nextSkipDoc) {
      if (this.skipper === null) {
        // Lazy init: first time this enum has ever been used for skipping
        this.skipper = new Lucene41SkipReader(this.docIn!.clone(), MAX_SKIP_LEVELS, BLOCK_SIZE, true, this.indexHasOffsets, this.indexHasPayloads);
      }

      if (!this.skipped) {
        lassert(() => this.skipOffset !== -1);
        // This is the first time this enum has skipped since reset() was called; load the skip data:
        this.skipper.initSkip(this.docTermStartFP + this.skipOffset, this.docTermStartFP, this.posTermStartFP, this.payTermStartFP, this.docFreq);
        this.skipped = true;
      }

      const newDocUpto = this.skipper.skipTo(target) + 1;

      if (newDocUpto > this.docUpto) {
        // Skipper moved
        lassert(() => newDocUpto % BLOCK_SIZE === 0, () => "got " + newDocUpto);
        this.docUpto = newDocUpto;

        // Force to read next block
        this.docBufferUpto = BLOCK_SIZE;
        this.accum = this.skipper.getDoc();
        this.docIn!.seek(this.skipper.getDocPointer());
        this.posPendingFP = this.skipper.getPosPointer();
        this.payPendingFP = this.skipper.getPayPointer();
        this.posPendingCount = this.skipper.getPosBufferUpto();
        this.lastStartOffset = 0; // new document
        this.payloadByteUpto = this.skipper.getPayloadByteUpto();
      }
      this.nextSkipDoc = this.skipper.getNextSkipDoc();
    }
    if (this.docUpto === this.docFreq) {
      return (this.doc = NO_MORE_DOCS);
    }
    if (this.docBufferUpto === BLOCK_SIZE) {
      this.refillDocs();
    }

    // Now scan:
    for (;;) {
      this.accum += this.docDeltaBuffer[this.docBufferUpto]!;
      this.freq_ = this.freqBuffer[this.docBufferUpto]!;
      this.posPendingCount += this.freq_;
      this.docBufferUpto++;
      this.docUpto++;

      if (this.accum >= target) {
        break;
      }
      if (this.docUpto === this.docFreq) {
        return (this.doc = NO_MORE_DOCS);
      }
    }

    if (this.liveDocs === null || this.liveDocs.get(this.accum)) {
      this.position = 0;
      this.lastStartOffset = 0;
      return (this.doc = this.accum);
    } else {
      return this.nextDoc();
    }
  }

  // TODO: in theory we could avoid loading frq block when not needed, ie, use skip data to load how far to seek the
  // pos pointer ... instead of having to load frq blocks only to sum up how many positions to skip
  private skipPositions(): void {
    // Skip positions now:
    let toSkip = this.posPendingCount - this.freq_;

    const leftInBlock = BLOCK_SIZE - this.posBufferUpto;
    if (toSkip < leftInBlock) {
      const end = this.posBufferUpto + toSkip;
      while (this.posBufferUpto < end) {
        if (this.indexHasPayloads) {
          this.payloadByteUpto += this.payloadLengthBuffer![this.posBufferUpto]!;
        }
        this.posBufferUpto++;
      }
    } else {
      toSkip -= leftInBlock;
      while (toSkip >= BLOCK_SIZE) {
        lassert(() => this.posIn.getFilePointer() !== this.lastPosBlockFP);
        this.reader.forUtil.skipBlock(this.posIn);

        if (this.indexHasPayloads) {
          // Skip payloadLength block:
          this.reader.forUtil.skipBlock(this.payIn);

          // Skip payloadBytes block:
          const numBytes = this.payIn.readVInt();
          this.payIn.seek(this.payIn.getFilePointer() + numBytes);
        }

        if (this.indexHasOffsets) {
          this.reader.forUtil.skipBlock(this.payIn);
          this.reader.forUtil.skipBlock(this.payIn);
        }
        toSkip -= BLOCK_SIZE;
      }
      this.refillPositions();
      this.payloadByteUpto = 0;
      this.posBufferUpto = 0;
      while (this.posBufferUpto < toSkip) {
        if (this.indexHasPayloads) {
          this.payloadByteUpto += this.payloadLengthBuffer![this.posBufferUpto]!;
        }
        this.posBufferUpto++;
      }
    }

    this.position = 0;
    this.lastStartOffset = 0;
  }

  nextPosition(): number {
    lassert(() => this.posPendingCount > 0);

    if (this.posPendingFP !== -1) {
      this.posIn.seek(this.posPendingFP);
      this.posPendingFP = -1;

      if (this.payPendingFP !== -1) {
        this.payIn.seek(this.payPendingFP);
        this.payPendingFP = -1;
      }

      // Force buffer refill:
      this.posBufferUpto = BLOCK_SIZE;
    }

    if (this.posPendingCount > this.freq_) {
      this.skipPositions();
      this.posPendingCount = this.freq_;
    }

    if (this.posBufferUpto === BLOCK_SIZE) {
      this.refillPositions();
      this.posBufferUpto = 0;
    }
    this.position += this.posDeltaBuffer[this.posBufferUpto]!;

    if (this.indexHasPayloads) {
      this.payloadLength = this.payloadLengthBuffer![this.posBufferUpto]!;
      this.payload!.bytes = this.payloadBytes!;
      this.payload!.offset = this.payloadByteUpto;
      this.payload!.length = this.payloadLength;
      this.payloadByteUpto += this.payloadLength;
    }

    if (this.indexHasOffsets) {
      this.startOffset_ = this.lastStartOffset + this.offsetStartDeltaBuffer![this.posBufferUpto]!;
      this.endOffset_ = this.startOffset_ + this.offsetLengthBuffer![this.posBufferUpto]!;
      this.lastStartOffset = this.startOffset_;
    }

    this.posBufferUpto++;
    this.posPendingCount--;
    return this.position;
  }

  startOffset(): number {
    return this.startOffset_;
  }

  endOffset(): number {
    return this.endOffset_;
  }

  getPayload(): BytesRef | null {
    if (this.payloadLength === 0) {
      return null;
    } else {
      return this.payload;
    }
  }

  cost(): number {
    return this.docFreq;
  }
}
