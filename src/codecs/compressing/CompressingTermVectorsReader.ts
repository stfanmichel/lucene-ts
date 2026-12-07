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

// Port of org.apache.lucene.codecs.compressing.CompressingTermVectorsReader (Lucene 5.2.1).
// Deviations: Java int[] are Int32Array (same 32-bit wrap-around arithmetic), `(int)(float * int)` goes through Math.fround
// and a saturating truncation; PackedInts / BlockPackedReaderIterator values are bigints converted with Number();
// the deprecated DocsAndPositionsEnum.OLD_NULL_SEMANTICS flag is a local constant.

import { AssertionError, IllegalStateException, NegativeArraySizeException, UnsupportedOperationException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import { Fields } from "../../index/Fields.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { PostingsEnum } from "../../index/PostingsEnum.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import { Terms } from "../../index/Terms.js";
import { TermsEnum, TermsEnumSeekStatus } from "../../index/TermsEnum.js";
import { AlreadyClosedException } from "../../store/AlreadyClosedException.js";
import { ByteArrayDataInput } from "../../store/ByteArrayDataInput.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { ArrayUtil } from "../../util/ArrayUtil.js";
import { lassert } from "../../util/assertions.js";
import type { Bits } from "../../util/Bits.js";
import { BytesRef } from "../../util/BytesRef.js";
import { IOUtils } from "../../util/IOUtils.js";
import { BlockPackedReaderIterator } from "../../util/packed/BlockPackedReaderIterator.js";
import { PackedInts, PackedIntsFormat, type PackedIntsReader } from "../../util/packed/PackedInts.js";
import { CodecUtil } from "../CodecUtil.js";
import { TermVectorsReader } from "../TermVectorsReader.js";
import type { CompressionMode } from "./CompressionMode.js";
import type { Decompressor } from "./Decompressor.js";
import { CompressingStoredFieldsIndexReader } from "./CompressingStoredFieldsIndexReader.js";
import { CompressingTermVectorsWriter as W } from "./CompressingTermVectorsWriter.js";

const OLD_NULL_SEMANTICS = 1 << 14; // DocsAndPositionsEnum.OLD_NULL_SEMANTICS

const I32_MAX = 2147483647;
const I32_MIN = -2147483648;

/** Java's (int) cast of a float: NaN is 0, out-of-range values saturate. */
function f2i(x: number): number {
  if (Number.isNaN(x)) return 0;
  if (x >= I32_MAX) return I32_MAX;
  if (x <= I32_MIN) return I32_MIN;
  return Math.trunc(x);
}

/** `new int[n]`: a negative size (corrupt data) fails like Java. */
function newInts(n: number): Int32Array {
  if (n < 0) throw new NegativeArraySizeException(String(n));
  return new Int32Array(n);
}

const floatConv = new DataView(new ArrayBuffer(4));

type IntArr = Int32Array;

function sum(arr: IntArr): number {
  let s = 0;
  for (const el of arr) {
    s = (s + el) | 0;
  }
  return s;
}

/** {@link TermVectorsReader} for {@link CompressingTermVectorsFormat}. */
export class CompressingTermVectorsReader extends TermVectorsReader {
  private readonly fieldInfos: FieldInfos;
  /** @internal */
  readonly indexReader: CompressingStoredFieldsIndexReader;
  /** @internal */
  readonly vectorsStream: IndexInput;
  private readonly version: number;
  private readonly packedIntsVersion: number;
  private readonly compressionMode: CompressionMode;
  private readonly decompressor: Decompressor;
  private readonly chunkSize: number;
  private readonly numDocs: number;
  private closed: boolean;
  private readonly reader: BlockPackedReaderIterator;
  private readonly numChunks: number; // number of compressed blocks written
  private readonly numDirtyChunks: number; // number of incomplete compressed blocks written
  private readonly maxPointer: number; // end of the data section

  /** Sole constructor, or the clone constructor (private in Java, selected by the argument type). */
  constructor(reader: CompressingTermVectorsReader);
  constructor(d: Directory, si: SegmentInfo, segmentSuffix: string, fn: FieldInfos, context: IOContext, formatName: string, compressionMode: CompressionMode);
  constructor(
    a: CompressingTermVectorsReader | Directory,
    si?: SegmentInfo,
    segmentSuffix?: string,
    fn?: FieldInfos,
    context?: IOContext,
    formatName?: string,
    compressionMode?: CompressionMode,
  ) {
    super();
    if (a instanceof CompressingTermVectorsReader) {
      // used by clone
      const reader = a;
      this.fieldInfos = reader.fieldInfos;
      this.vectorsStream = reader.vectorsStream.clone();
      this.indexReader = reader.indexReader.clone();
      this.packedIntsVersion = reader.packedIntsVersion;
      this.compressionMode = reader.compressionMode;
      this.decompressor = reader.decompressor.clone();
      this.chunkSize = reader.chunkSize;
      this.numDocs = reader.numDocs;
      this.reader = new BlockPackedReaderIterator(this.vectorsStream, this.packedIntsVersion, W.PACKED_BLOCK_SIZE, 0);
      this.version = reader.version;
      this.numChunks = reader.numChunks;
      this.numDirtyChunks = reader.numDirtyChunks;
      this.maxPointer = reader.maxPointer;
      this.closed = false;
      return;
    }
    const d = a;
    this.compressionMode = compressionMode!;
    const segment = si!.name;
    let success = false;
    this.fieldInfos = fn!;
    this.numDocs = si!.maxDoc();
    let version = -1;
    let indexReader: CompressingStoredFieldsIndexReader | null = null;

    let maxPointer = -1;

    // Load the index into memory
    const indexName = IndexFileNames.segmentFileName(segment, segmentSuffix!, W.VECTORS_INDEX_EXTENSION)!;
    const input = d.openChecksumInput(indexName, context!);
    try {
      let priorE: unknown = null;
      try {
        const codecNameIdx = formatName! + W.CODEC_SFX_IDX;
        version = CodecUtil.checkIndexHeader(input, codecNameIdx, W.VERSION_START, W.VERSION_CURRENT, si!.getId()!, segmentSuffix!);
        lassert(() => CodecUtil.indexHeaderLength(codecNameIdx, segmentSuffix!) === input.getFilePointer());
        indexReader = new CompressingStoredFieldsIndexReader(input, si!);
        maxPointer = Number(input.readVLong()); // the end of the data section
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(input, priorE);
      }
    } finally {
      input.close();
    }

    this.version = version;
    this.indexReader = indexReader!;
    this.maxPointer = maxPointer;

    // fields are final in Java; TS needs them definitely assigned
    let vectorsStream!: IndexInput;
    let numChunks = 0;
    let numDirtyChunks = 0;
    let packedIntsVersion = 0;
    let chunkSize = 0;
    let decompressor!: Decompressor;
    try {
      // Open the data file and read metadata
      const vectorsStreamFN = IndexFileNames.segmentFileName(segment, segmentSuffix!, W.VECTORS_EXTENSION)!;
      vectorsStream = d.openInput(vectorsStreamFN, context!);
      this.vectorsStream = vectorsStream;
      const codecNameDat = formatName! + W.CODEC_SFX_DAT;
      const version2 = CodecUtil.checkIndexHeader(vectorsStream, codecNameDat, W.VERSION_START, W.VERSION_CURRENT, si!.getId()!, segmentSuffix!);
      if (version !== version2) {
        throw new CorruptIndexException("Version mismatch between stored fields index and data: " + version + " != " + version2, vectorsStream);
      }
      lassert(() => CodecUtil.indexHeaderLength(codecNameDat, segmentSuffix!) === vectorsStream.getFilePointer());

      const pos = vectorsStream.getFilePointer();

      if (version >= W.VERSION_CHUNK_STATS) {
        vectorsStream.seek(maxPointer);
        numChunks = Number(vectorsStream.readVLong());
        numDirtyChunks = Number(vectorsStream.readVLong());
        if (numDirtyChunks > numChunks) {
          throw new CorruptIndexException("invalid chunk counts: dirty=" + numDirtyChunks + ", total=" + numChunks, vectorsStream);
        }
      } else {
        numChunks = numDirtyChunks = -1;
      }
      this.numChunks = numChunks;
      this.numDirtyChunks = numDirtyChunks;

      // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least
      // verify proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap
      // and can detect some forms of corruption such as file truncation.
      CodecUtil.retrieveChecksum(vectorsStream);
      vectorsStream.seek(pos);

      packedIntsVersion = vectorsStream.readVInt();
      chunkSize = vectorsStream.readVInt();
      decompressor = compressionMode!.newDecompressor();
      this.packedIntsVersion = packedIntsVersion;
      this.chunkSize = chunkSize;
      this.decompressor = decompressor;
      this.reader = new BlockPackedReaderIterator(vectorsStream, packedIntsVersion, W.PACKED_BLOCK_SIZE, 0);
      this.closed = false;

      success = true;
    } finally {
      if (!success) {
        // `this` may be incompletely constructed: close the stream if it was opened
        IOUtils.closeWhileHandlingException(vectorsStream);
      }
    }
  }

  /** @internal */
  getCompressionMode(): CompressionMode {
    return this.compressionMode;
  }

  /** @internal */
  getChunkSize(): number {
    return this.chunkSize;
  }

  /** @internal */
  getPackedIntsVersion(): number {
    return this.packedIntsVersion;
  }

  /** @internal */
  getVersion(): number {
    return this.version;
  }

  /** @internal */
  getIndexReader(): CompressingStoredFieldsIndexReader {
    return this.indexReader;
  }

  /** @internal */
  getVectorsStream(): IndexInput {
    return this.vectorsStream;
  }

  /** @internal */
  getMaxPointer(): number {
    return this.maxPointer;
  }

  /** @internal */
  getNumChunks(): number {
    return this.numChunks;
  }

  /** @internal */
  getNumDirtyChunks(): number {
    return this.numDirtyChunks;
  }

  /** @throws AlreadyClosedException if this TermVectorsReader is closed */
  private ensureOpen(): void {
    if (this.closed) {
      throw new AlreadyClosedException("this FieldsReader is closed");
    }
  }

  close(): void {
    if (!this.closed) {
      IOUtils.close(this.vectorsStream);
      this.closed = true;
    }
  }

  clone(): TermVectorsReader {
    return new CompressingTermVectorsReader(this);
  }

  get(doc: number): Fields | null {
    this.ensureOpen();
    const vectorsStream = this.vectorsStream;
    const reader = this.reader;

    // seek to the right place
    {
      const startPointer = this.indexReader.getStartPointer(doc);
      vectorsStream.seek(startPointer);
    }

    // decode
    // - docBase: first doc ID of the chunk
    // - chunkDocs: number of docs of the chunk
    const docBase = vectorsStream.readVInt();
    const chunkDocs = vectorsStream.readVInt();
    if (doc < docBase || doc >= docBase + chunkDocs || docBase + chunkDocs > this.numDocs) {
      throw new CorruptIndexException("docBase=" + docBase + ",chunkDocs=" + chunkDocs + ",doc=" + doc, vectorsStream);
    }

    let skip: number; // number of fields to skip
    let numFields: number; // number of fields of the document we're looking for
    let totalFields: number; // total number of fields of the chunk (sum for all docs)
    if (chunkDocs === 1) {
      skip = 0;
      numFields = totalFields = vectorsStream.readVInt();
    } else {
      reader.reset(vectorsStream, chunkDocs);
      let s = 0;
      for (let i = docBase; i < doc; ++i) {
        s = (s + Number(reader.next())) | 0;
      }
      skip = s;
      numFields = Number(reader.next()) | 0;
      s = (s + numFields) | 0;
      for (let i = doc + 1; i < docBase + chunkDocs; ++i) {
        s = (s + Number(reader.next())) | 0;
      }
      totalFields = s;
    }

    if (numFields === 0) {
      // no vectors
      return null;
    }

    // read field numbers that have term vectors
    const fieldNums: IntArr = (() => {
      const token = vectorsStream.readByte() & 0xff;
      lassert(() => token !== 0); // means no term vectors, cannot happen since we checked for numFields == 0
      const bitsPerFieldNum = token & 0x1f;
      let totalDistinctFields = token >>> 5;
      if (totalDistinctFields === 0x07) {
        totalDistinctFields += vectorsStream.readVInt();
      }
      ++totalDistinctFields;
      const it = PackedInts.getReaderIteratorNoHeader(vectorsStream, PackedIntsFormat.PACKED, this.packedIntsVersion, totalDistinctFields, bitsPerFieldNum, 1);
      const nums = newInts(totalDistinctFields);
      for (let i = 0; i < totalDistinctFields; ++i) {
        nums[i] = Number(it.next());
      }
      return nums;
    })();

    // read field numbers and flags
    const fieldNumOffs = newInts(numFields);
    let flags: PackedIntsReader;
    {
      const bitsPerOff = PackedInts.bitsRequired(BigInt(fieldNums.length - 1));
      const allFieldNumOffs = PackedInts.getReaderNoHeader(vectorsStream, PackedIntsFormat.PACKED, this.packedIntsVersion, totalFields, bitsPerOff);
      switch (vectorsStream.readVInt()) {
        case 0: {
          const fieldFlags = PackedInts.getReaderNoHeader(vectorsStream, PackedIntsFormat.PACKED, this.packedIntsVersion, fieldNums.length, W.FLAGS_BITS);
          const f = PackedInts.getMutable(totalFields, W.FLAGS_BITS, PackedInts.COMPACT);
          for (let i = 0; i < totalFields; ++i) {
            const fieldNumOff = Number(allFieldNumOffs.get(i));
            lassert(() => fieldNumOff >= 0 && fieldNumOff < fieldNums.length);
            const fgs = Number(fieldFlags.get(fieldNumOff));
            f.set(i, BigInt(fgs));
          }
          flags = f;
          break;
        }
        case 1:
          flags = PackedInts.getReaderNoHeader(vectorsStream, PackedIntsFormat.PACKED, this.packedIntsVersion, totalFields, W.FLAGS_BITS);
          break;
        default:
          throw new AssertionError();
      }
      for (let i = 0; i < numFields; ++i) {
        fieldNumOffs[i] = Number(allFieldNumOffs.get(skip + i));
      }
    }

    // number of terms per field for all fields
    let numTerms: PackedIntsReader;
    let totalTerms: number;
    {
      const bitsRequired = vectorsStream.readVInt();
      numTerms = PackedInts.getReaderNoHeader(vectorsStream, PackedIntsFormat.PACKED, this.packedIntsVersion, totalFields, bitsRequired);
      let s = 0;
      for (let i = 0; i < totalFields; ++i) {
        s = (s + Number(numTerms.get(i))) | 0;
      }
      totalTerms = s;
    }

    // term lengths
    let docOff = 0;
    let docLen = 0;
    let totalLen: number;
    const fieldLengths = newInts(numFields);
    const prefixLengths: IntArr[] = new Array(numFields);
    const suffixLengths: IntArr[] = new Array(numFields);
    {
      reader.reset(vectorsStream, totalTerms);
      // skip
      let toSkip = 0;
      for (let i = 0; i < skip; ++i) {
        toSkip = (toSkip + Number(numTerms.get(i))) | 0;
      }
      reader.skip(toSkip);
      // read prefix lengths
      for (let i = 0; i < numFields; ++i) {
        const termCount = Number(numTerms.get(skip + i)) | 0;
        const fieldPrefixLengths = newInts(termCount);
        prefixLengths[i] = fieldPrefixLengths;
        for (let j = 0; j < termCount; ) {
          const next = reader.nextRef(termCount - j);
          for (let k = 0; k < next.length; ++k) {
            fieldPrefixLengths[j++] = Number(next.longs[next.offset + k]!);
          }
        }
      }
      reader.skip(totalTerms - reader.ord());

      reader.reset(vectorsStream, totalTerms);
      // skip
      toSkip = 0;
      for (let i = 0; i < skip; ++i) {
        for (let j = 0; j < numTerms.get(i); ++j) {
          docOff = (docOff + Number(reader.next())) | 0;
        }
      }
      for (let i = 0; i < numFields; ++i) {
        const termCount = Number(numTerms.get(skip + i)) | 0;
        const fieldSuffixLengths = newInts(termCount);
        suffixLengths[i] = fieldSuffixLengths;
        for (let j = 0; j < termCount; ) {
          const next = reader.nextRef(termCount - j);
          for (let k = 0; k < next.length; ++k) {
            fieldSuffixLengths[j++] = Number(next.longs[next.offset + k]!);
          }
        }
        fieldLengths[i] = sum(suffixLengths[i]!);
        docLen = (docLen + fieldLengths[i]!) | 0;
      }
      totalLen = (docOff + docLen) | 0;
      for (let i = skip + numFields; i < totalFields; ++i) {
        for (let j = 0; j < numTerms.get(i); ++j) {
          totalLen = (totalLen + Number(reader.next())) | 0;
        }
      }
    }

    // term freqs
    const termFreqs = newInts(totalTerms);
    {
      reader.reset(vectorsStream, totalTerms);
      for (let i = 0; i < totalTerms; ) {
        const next = reader.nextRef(totalTerms - i);
        for (let k = 0; k < next.length; ++k) {
          termFreqs[i++] = 1 + Number(next.longs[next.offset + k]!);
        }
      }
    }

    // total number of positions, offsets and payloads
    let totalPositions = 0;
    let totalOffsets = 0;
    let totalPayloads = 0;
    for (let i = 0, termIndex = 0; i < totalFields; ++i) {
      const f = Number(flags.get(i));
      const termCount = Number(numTerms.get(i));
      for (let j = 0; j < termCount; ++j) {
        const freq = termFreqs[termIndex++]!;
        if ((f & W.POSITIONS) !== 0) {
          totalPositions = (totalPositions + freq) | 0;
        }
        if ((f & W.OFFSETS) !== 0) {
          totalOffsets = (totalOffsets + freq) | 0;
        }
        if ((f & W.PAYLOADS) !== 0) {
          totalPayloads = (totalPayloads + freq) | 0;
        }
      }
      lassert(() => i !== totalFields - 1 || termIndex === totalTerms, () => termIndex + " " + totalTerms);
    }

    const positionIndex = this.positionIndex(skip, numFields, numTerms, termFreqs);
    let positions: (IntArr | null)[];
    let startOffsets: (IntArr | null)[];
    let lengths: (IntArr | null)[];
    if (totalPositions > 0) {
      positions = this.readPositions(skip, numFields, flags, numTerms, termFreqs, W.POSITIONS, totalPositions, positionIndex);
    } else {
      positions = new Array(numFields).fill(null);
    }

    if (totalOffsets > 0) {
      // average number of chars per term
      const charsPerTerm = new Float32Array(fieldNums.length);
      for (let i = 0; i < charsPerTerm.length; ++i) {
        floatConv.setInt32(0, vectorsStream.readInt());
        charsPerTerm[i] = floatConv.getFloat32(0);
      }
      startOffsets = this.readPositions(skip, numFields, flags, numTerms, termFreqs, W.OFFSETS, totalOffsets, positionIndex);
      lengths = this.readPositions(skip, numFields, flags, numTerms, termFreqs, W.OFFSETS, totalOffsets, positionIndex);

      for (let i = 0; i < numFields; ++i) {
        const fStartOffsets = startOffsets[i];
        const fPositions = positions[i];
        // patch offsets from positions
        if (fStartOffsets != null && fPositions != null) {
          const fieldCharsPerTerm = charsPerTerm[fieldNumOffs[i]!]!;
          for (let j = 0; j < fStartOffsets.length; ++j) {
            fStartOffsets[j] = (fStartOffsets[j]! + f2i(Math.fround(fieldCharsPerTerm * fPositions[j]!))) | 0;
          }
        }
        if (fStartOffsets != null) {
          const fPrefixLengths = prefixLengths[i]!;
          const fSuffixLengths = suffixLengths[i]!;
          const fLengths = lengths[i]!;
          const pIdx = positionIndex[i]!;
          for (let j = 0, end = Number(numTerms.get(skip + i)); j < end; ++j) {
            // delta-decode start offsets and  patch lengths using term lengths
            const termLength = (fPrefixLengths[j]! + fSuffixLengths[j]!) | 0;
            lengths[i]![pIdx[j]!] = (lengths[i]![pIdx[j]!]! + termLength) | 0;
            for (let k = pIdx[j]! + 1; k < pIdx[j + 1]!; ++k) {
              fStartOffsets[k] = (fStartOffsets[k]! + fStartOffsets[k - 1]!) | 0;
              fLengths[k] = (fLengths[k]! + termLength) | 0;
            }
          }
        }
      }
    } else {
      startOffsets = lengths = new Array(numFields).fill(null);
    }
    if (totalPositions > 0) {
      // delta-decode positions
      for (let i = 0; i < numFields; ++i) {
        const fPositions = positions[i];
        const fpositionIndex = positionIndex[i]!;
        if (fPositions != null) {
          for (let j = 0, end = Number(numTerms.get(skip + i)); j < end; ++j) {
            // delta-decode start offsets
            for (let k = fpositionIndex[j]! + 1; k < fpositionIndex[j + 1]!; ++k) {
              fPositions[k] = (fPositions[k]! + fPositions[k - 1]!) | 0;
            }
          }
        }
      }
    }

    // payload lengths
    const payloadIndex: (IntArr | null)[] = new Array(numFields).fill(null);
    let totalPayloadLength = 0;
    let payloadOff = 0;
    let payloadLen = 0;
    if (totalPayloads > 0) {
      reader.reset(vectorsStream, totalPayloads);
      // skip
      let termIndex = 0;
      for (let i = 0; i < skip; ++i) {
        const f = Number(flags.get(i));
        const termCount = Number(numTerms.get(i));
        if ((f & W.PAYLOADS) !== 0) {
          for (let j = 0; j < termCount; ++j) {
            const freq = termFreqs[termIndex + j]!;
            for (let k = 0; k < freq; ++k) {
              const l = Number(reader.next());
              payloadOff = (payloadOff + l) | 0;
            }
          }
        }
        termIndex += termCount;
      }
      totalPayloadLength = payloadOff;
      // read doc payload lengths
      for (let i = 0; i < numFields; ++i) {
        const f = Number(flags.get(skip + i));
        const termCount = Number(numTerms.get(skip + i));
        if ((f & W.PAYLOADS) !== 0) {
          const totalFreq = positionIndex[i]![termCount]!;
          const pi = newInts(totalFreq + 1);
          payloadIndex[i] = pi;
          let posIdx = 0;
          pi[posIdx] = payloadLen;
          for (let j = 0; j < termCount; ++j) {
            const freq = termFreqs[termIndex + j]!;
            for (let k = 0; k < freq; ++k) {
              const payloadLength = Number(reader.next());
              payloadLen = (payloadLen + payloadLength) | 0;
              pi[posIdx + 1] = payloadLen;
              ++posIdx;
            }
          }
          lassert(() => posIdx === totalFreq);
        }
        termIndex += termCount;
      }
      totalPayloadLength = (totalPayloadLength + payloadLen) | 0;
      for (let i = skip + numFields; i < totalFields; ++i) {
        const f = Number(flags.get(i));
        const termCount = Number(numTerms.get(i));
        if ((f & W.PAYLOADS) !== 0) {
          for (let j = 0; j < termCount; ++j) {
            const freq = termFreqs[termIndex + j]!;
            for (let k = 0; k < freq; ++k) {
              totalPayloadLength = (totalPayloadLength + Number(reader.next())) | 0;
            }
          }
        }
        termIndex += termCount;
      }
      lassert(() => termIndex === totalTerms, () => termIndex + " " + totalTerms);
    }

    // decompress data
    const suffixBytes = new BytesRef();
    this.decompressor.decompress(vectorsStream, (totalLen + totalPayloadLength) | 0, (docOff + payloadOff) | 0, (docLen + payloadLen) | 0, suffixBytes);
    suffixBytes.length = docLen;
    const payloadBytes = new BytesRef(suffixBytes.bytes, suffixBytes.offset + docLen, payloadLen);

    const fieldFlags = newInts(numFields);
    for (let i = 0; i < numFields; ++i) {
      fieldFlags[i] = Number(flags.get(skip + i));
    }

    const fieldNumTerms = newInts(numFields);
    for (let i = 0; i < numFields; ++i) {
      fieldNumTerms[i] = Number(numTerms.get(skip + i));
    }

    const fieldTermFreqs: IntArr[] = new Array(numFields);
    {
      let termIdx = 0;
      for (let i = 0; i < skip; ++i) {
        termIdx = (termIdx + Number(numTerms.get(i))) | 0;
      }
      for (let i = 0; i < numFields; ++i) {
        const termCount = Number(numTerms.get(skip + i)) | 0;
        fieldTermFreqs[i] = newInts(termCount);
        for (let j = 0; j < termCount; ++j) {
          fieldTermFreqs[i]![j] = termFreqs[termIdx++]!;
        }
      }
    }

    lassert(() => sum(fieldLengths) === docLen, () => sum(fieldLengths) + " != " + docLen);

    return new TVFields(
      this.fieldInfos,
      fieldNums,
      fieldFlags,
      fieldNumOffs,
      fieldNumTerms,
      fieldLengths,
      prefixLengths,
      suffixLengths,
      fieldTermFreqs,
      positionIndex,
      positions,
      startOffsets,
      lengths,
      payloadBytes,
      payloadIndex,
      suffixBytes,
    );
  }

  // field -> term index -> position index
  private positionIndex(skip: number, numFields: number, numTerms: PackedIntsReader, termFreqs: IntArr): IntArr[] {
    const positionIndex: IntArr[] = new Array(numFields);
    let termIndex = 0;
    for (let i = 0; i < skip; ++i) {
      const termCount = Number(numTerms.get(i));
      termIndex = (termIndex + termCount) | 0;
    }
    for (let i = 0; i < numFields; ++i) {
      const termCount = Number(numTerms.get(skip + i)) | 0;
      const pi = newInts(termCount + 1);
      positionIndex[i] = pi;
      for (let j = 0; j < termCount; ++j) {
        const freq = termFreqs[termIndex + j]!;
        pi[j + 1] = (pi[j]! + freq) | 0;
      }
      termIndex = (termIndex + termCount) | 0;
    }
    return positionIndex;
  }

  private readPositions(
    skip: number,
    numFields: number,
    flags: PackedIntsReader,
    numTerms: PackedIntsReader,
    termFreqs: IntArr,
    flag: number,
    totalPositions: number,
    positionIndex: IntArr[],
  ): (IntArr | null)[] {
    const positions: (IntArr | null)[] = new Array(numFields).fill(null);
    const reader = this.reader;
    reader.reset(this.vectorsStream, totalPositions);
    // skip
    let toSkip = 0;
    let termIndex = 0;
    for (let i = 0; i < skip; ++i) {
      const f = Number(flags.get(i));
      const termCount = Number(numTerms.get(i));
      if ((f & flag) !== 0) {
        for (let j = 0; j < termCount; ++j) {
          const freq = termFreqs[termIndex + j]!;
          toSkip = (toSkip + freq) | 0;
        }
      }
      termIndex += termCount;
    }
    reader.skip(toSkip);
    // read doc positions
    for (let i = 0; i < numFields; ++i) {
      const f = Number(flags.get(skip + i));
      const termCount = Number(numTerms.get(skip + i));
      if ((f & flag) !== 0) {
        const totalFreq = positionIndex[i]![termCount]!;
        const fieldPositions = newInts(totalFreq);
        positions[i] = fieldPositions;
        for (let j = 0; j < totalFreq; ) {
          const nextPositions = reader.nextRef(totalFreq - j);
          for (let k = 0; k < nextPositions.length; ++k) {
            fieldPositions[j++] = Number(nextPositions.longs[nextPositions.offset + k]!);
          }
        }
      }
      termIndex += termCount;
    }
    reader.skip(totalPositions - reader.ord());
    return positions;
  }

  ramBytesUsed(): number {
    return this.indexReader.ramBytesUsed();
  }

  getChildResources(): readonly Accountable[] {
    return [Accountables.namedAccountable("term vector index", this.indexReader)];
  }

  checkIntegrity(): void {
    CodecUtil.checksumEntireFile(this.vectorsStream);
  }

  override toString(): string {
    return "CompressingTermVectorsReader(mode=" + this.compressionMode + ",chunksize=" + this.chunkSize + ")";
  }
}

class TVFields extends Fields {
  private readonly fieldInfos: FieldInfos;
  private readonly fieldNums: IntArr;
  private readonly fieldFlags: IntArr;
  private readonly fieldNumOffs: IntArr;
  private readonly numTerms: IntArr;
  private readonly fieldLengths: IntArr;
  private readonly prefixLengths: IntArr[];
  private readonly suffixLengths: IntArr[];
  private readonly termFreqs: IntArr[];
  private readonly positionIndex: IntArr[];
  private readonly positions: (IntArr | null)[];
  private readonly startOffsets: (IntArr | null)[];
  private readonly lengths: (IntArr | null)[];
  private readonly payloadIndex: (IntArr | null)[];
  private readonly suffixBytes: BytesRef;
  private readonly payloadBytes: BytesRef;

  constructor(
    fieldInfos: FieldInfos,
    fieldNums: IntArr,
    fieldFlags: IntArr,
    fieldNumOffs: IntArr,
    numTerms: IntArr,
    fieldLengths: IntArr,
    prefixLengths: IntArr[],
    suffixLengths: IntArr[],
    termFreqs: IntArr[],
    positionIndex: IntArr[],
    positions: (IntArr | null)[],
    startOffsets: (IntArr | null)[],
    lengths: (IntArr | null)[],
    payloadBytes: BytesRef,
    payloadIndex: (IntArr | null)[],
    suffixBytes: BytesRef,
  ) {
    super();
    this.fieldInfos = fieldInfos;
    this.fieldNums = fieldNums;
    this.fieldFlags = fieldFlags;
    this.fieldNumOffs = fieldNumOffs;
    this.numTerms = numTerms;
    this.fieldLengths = fieldLengths;
    this.prefixLengths = prefixLengths;
    this.suffixLengths = suffixLengths;
    this.termFreqs = termFreqs;
    this.positionIndex = positionIndex;
    this.positions = positions;
    this.startOffsets = startOffsets;
    this.lengths = lengths;
    this.payloadBytes = payloadBytes;
    this.payloadIndex = payloadIndex;
    this.suffixBytes = suffixBytes;
  }

  [Symbol.iterator](): Iterator<string> {
    let i = 0;
    return {
      next: (): IteratorResult<string> => {
        if (!(i < this.fieldNumOffs.length)) {
          return { done: true, value: undefined };
        }
        const fieldNum = this.fieldNums[this.fieldNumOffs[i++]!]!;
        return { done: false, value: this.fieldInfos.fieldInfo(fieldNum)!.name };
      },
    };
  }

  terms(field: string): Terms | null {
    const fieldInfo: FieldInfo | null = this.fieldInfos.fieldInfo(field);
    if (fieldInfo === null) {
      return null;
    }
    let idx = -1;
    for (let i = 0; i < this.fieldNumOffs.length; ++i) {
      if (this.fieldNums[this.fieldNumOffs[i]!] === fieldInfo.number) {
        idx = i;
        break;
      }
    }

    if (idx === -1 || this.numTerms[idx] === 0) {
      // no term
      return null;
    }
    let fieldOff = 0;
    let fieldLen = -1;
    for (let i = 0; i < this.fieldNumOffs.length; ++i) {
      if (i < idx) {
        fieldOff += this.fieldLengths[i]!;
      } else {
        fieldLen = this.fieldLengths[i]!;
        break;
      }
    }
    lassert(() => fieldLen >= 0);
    return new TVTerms(
      this.numTerms[idx]!,
      this.fieldFlags[idx]!,
      this.prefixLengths[idx]!,
      this.suffixLengths[idx]!,
      this.termFreqs[idx]!,
      this.positionIndex[idx]!,
      this.positions[idx] ?? null,
      this.startOffsets[idx] ?? null,
      this.lengths[idx] ?? null,
      this.payloadIndex[idx] ?? null,
      this.payloadBytes,
      new BytesRef(this.suffixBytes.bytes, this.suffixBytes.offset + fieldOff, fieldLen),
    );
  }

  size(): number {
    return this.fieldNumOffs.length;
  }
}

class TVTerms extends Terms {
  private readonly numTerms: number;
  private readonly flags: number;
  private readonly prefixLengths: IntArr;
  private readonly suffixLengths: IntArr;
  private readonly termFreqs: IntArr;
  private readonly positionIndex: IntArr;
  private readonly positions: IntArr | null;
  private readonly startOffsets: IntArr | null;
  private readonly lengths: IntArr | null;
  private readonly payloadIndex: IntArr | null;
  private readonly termBytes: BytesRef;
  private readonly payloadBytes: BytesRef;

  constructor(
    numTerms: number,
    flags: number,
    prefixLengths: IntArr,
    suffixLengths: IntArr,
    termFreqs: IntArr,
    positionIndex: IntArr,
    positions: IntArr | null,
    startOffsets: IntArr | null,
    lengths: IntArr | null,
    payloadIndex: IntArr | null,
    payloadBytes: BytesRef,
    termBytes: BytesRef,
  ) {
    super();
    this.numTerms = numTerms;
    this.flags = flags;
    this.prefixLengths = prefixLengths;
    this.suffixLengths = suffixLengths;
    this.termFreqs = termFreqs;
    this.positionIndex = positionIndex;
    this.positions = positions;
    this.startOffsets = startOffsets;
    this.lengths = lengths;
    this.payloadIndex = payloadIndex;
    this.payloadBytes = payloadBytes;
    this.termBytes = termBytes;
  }

  iterator(): TermsEnum {
    const termsEnum = new TVTermsEnum();
    termsEnum.reset(
      this.numTerms,
      this.flags,
      this.prefixLengths,
      this.suffixLengths,
      this.termFreqs,
      this.positionIndex,
      this.positions,
      this.startOffsets,
      this.lengths,
      this.payloadIndex,
      this.payloadBytes,
      new ByteArrayDataInput(this.termBytes.bytes, this.termBytes.offset, this.termBytes.length),
    );
    return termsEnum;
  }

  size(): number {
    return this.numTerms;
  }

  getSumTotalTermFreq(): number {
    return -1;
  }

  getSumDocFreq(): number {
    return this.numTerms;
  }

  getDocCount(): number {
    return 1;
  }

  hasFreqs(): boolean {
    return true;
  }

  hasOffsets(): boolean {
    return (this.flags & W.OFFSETS) !== 0;
  }

  hasPositions(): boolean {
    return (this.flags & W.POSITIONS) !== 0;
  }

  hasPayloads(): boolean {
    return (this.flags & W.PAYLOADS) !== 0;
  }
}

class TVTermsEnum extends TermsEnum {
  private numTerms = 0;
  private startPos = 0;
  private ord_ = 0;
  private prefixLengths!: IntArr;
  private suffixLengths!: IntArr;
  private termFreqs!: IntArr;
  private positionIndex!: IntArr;
  private positions: IntArr | null = null;
  private startOffsets: IntArr | null = null;
  private lengths: IntArr | null = null;
  private payloadIndex: IntArr | null = null;
  private in_!: ByteArrayDataInput;
  private payloads!: BytesRef;
  private readonly term_: BytesRef;

  constructor() {
    super();
    this.term_ = new BytesRef(16);
  }

  reset(
    numTerms: number,
    _flags: number,
    prefixLengths: IntArr,
    suffixLengths: IntArr,
    termFreqs: IntArr,
    positionIndex: IntArr,
    positions: IntArr | null,
    startOffsets: IntArr | null,
    lengths: IntArr | null,
    payloadIndex: IntArr | null,
    payloads: BytesRef,
    in_: ByteArrayDataInput,
  ): void;
  reset(): void;
  reset(
    numTerms?: number,
    _flags?: number,
    prefixLengths?: IntArr,
    suffixLengths?: IntArr,
    termFreqs?: IntArr,
    positionIndex?: IntArr,
    positions?: IntArr | null,
    startOffsets?: IntArr | null,
    lengths?: IntArr | null,
    payloadIndex?: IntArr | null,
    payloads?: BytesRef,
    in_?: ByteArrayDataInput,
  ): void {
    if (numTerms !== undefined) {
      this.numTerms = numTerms;
      this.prefixLengths = prefixLengths!;
      this.suffixLengths = suffixLengths!;
      this.termFreqs = termFreqs!;
      this.positionIndex = positionIndex!;
      this.positions = positions!;
      this.startOffsets = startOffsets!;
      this.lengths = lengths!;
      this.payloadIndex = payloadIndex!;
      this.payloads = payloads!;
      this.in_ = in_!;
      this.startPos = in_!.getPosition();
    }
    this.term_.length = 0;
    this.in_.setPosition(this.startPos);
    this.ord_ = -1;
  }

  next(): BytesRef | null {
    if (this.ord_ === this.numTerms - 1) {
      return null;
    } else {
      lassert(() => this.ord_ < this.numTerms);
      ++this.ord_;
    }

    // read term
    const term = this.term_;
    term.offset = 0;
    term.length = this.prefixLengths[this.ord_]! + this.suffixLengths[this.ord_]!;
    if (term.length > term.bytes.length) {
      term.bytes = ArrayUtil.grow(term.bytes, term.length);
    }
    this.in_.readBytes(term.bytes, this.prefixLengths[this.ord_]!, this.suffixLengths[this.ord_]!);

    return term;
  }

  seekCeil(text: BytesRef): TermsEnumSeekStatus {
    if (this.ord_ < this.numTerms && this.ord_ >= 0) {
      const cmp = this.term().compareTo(text);
      if (cmp === 0) {
        return TermsEnumSeekStatus.FOUND;
      } else if (cmp > 0) {
        this.reset();
      }
    }
    // linear scan
    for (;;) {
      const term = this.next();
      if (term === null) {
        return TermsEnumSeekStatus.END;
      }
      const cmp = term.compareTo(text);
      if (cmp > 0) {
        return TermsEnumSeekStatus.NOT_FOUND;
      } else if (cmp === 0) {
        return TermsEnumSeekStatus.FOUND;
      }
    }
  }

  protected seekExactOrd(_ord: number): void {
    throw new UnsupportedOperationException();
  }

  term(): BytesRef {
    return this.term_;
  }

  ord(): number {
    throw new UnsupportedOperationException();
  }

  docFreq(): number {
    return 1;
  }

  totalTermFreq(): number {
    return this.termFreqs[this.ord_]!;
  }

  postings(liveDocs: Bits | null, reuse: PostingsEnum | null, flags: number = PostingsEnum.FREQS): PostingsEnum | null {
    if (PostingsEnum.featureRequested(flags, OLD_NULL_SEMANTICS)) {
      if (this.positions === null && this.startOffsets === null) {
        // Positions nor offsets were indexed:
        return null;
      }
    }

    let docsEnum: TVPostingsEnum;
    if (reuse !== null && reuse instanceof TVPostingsEnum) {
      docsEnum = reuse;
    } else {
      docsEnum = new TVPostingsEnum();
    }

    docsEnum.reset(liveDocs, this.termFreqs[this.ord_]!, this.positionIndex[this.ord_]!, this.positions, this.startOffsets, this.lengths, this.payloads, this.payloadIndex);
    return docsEnum;
  }
}

class TVPostingsEnum extends PostingsEnum {
  private liveDocs: Bits | null = null;
  private doc = -1;
  private termFreq = 0;
  private positionIndex = 0;
  private positions: IntArr | null = null;
  private startOffsets: IntArr | null = null;
  private lengths: IntArr | null = null;
  private readonly payload: BytesRef;
  private payloadIndex: IntArr | null = null;
  private basePayloadOffset = 0;
  private i = 0;

  constructor() {
    super();
    this.payload = new BytesRef();
  }

  reset(
    liveDocs: Bits | null,
    freq: number,
    positionIndex: number,
    positions: IntArr | null,
    startOffsets: IntArr | null,
    lengths: IntArr | null,
    payloads: BytesRef,
    payloadIndex: IntArr | null,
  ): void {
    this.liveDocs = liveDocs;
    this.termFreq = freq;
    this.positionIndex = positionIndex;
    this.positions = positions;
    this.startOffsets = startOffsets;
    this.lengths = lengths;
    this.basePayloadOffset = payloads.offset;
    this.payload.bytes = payloads.bytes;
    this.payload.offset = this.payload.length = 0;
    this.payloadIndex = payloadIndex;

    this.doc = this.i = -1;
  }

  private checkDoc(): void {
    if (this.doc === PostingsEnum.NO_MORE_DOCS) {
      throw new IllegalStateException("DocsEnum exhausted");
    } else if (this.doc === -1) {
      throw new IllegalStateException("DocsEnum not started");
    }
  }

  private checkPosition(): void {
    this.checkDoc();
    if (this.i < 0) {
      throw new IllegalStateException("Position enum not started");
    } else if (this.i >= this.termFreq) {
      throw new IllegalStateException("Read past last position");
    }
  }

  nextPosition(): number {
    if (this.doc !== 0) {
      throw new IllegalStateException();
    } else if (this.i >= this.termFreq - 1) {
      throw new IllegalStateException("Read past last position");
    }

    ++this.i;

    if (this.payloadIndex !== null) {
      this.payload.offset = this.basePayloadOffset + this.payloadIndex[this.positionIndex + this.i]!;
      this.payload.length = this.payloadIndex[this.positionIndex + this.i + 1]! - this.payloadIndex[this.positionIndex + this.i]!;
    }

    if (this.positions === null) {
      return -1;
    } else {
      return this.positions[this.positionIndex + this.i]!;
    }
  }

  startOffset(): number {
    this.checkPosition();
    if (this.startOffsets === null) {
      return -1;
    } else {
      return this.startOffsets[this.positionIndex + this.i]!;
    }
  }

  endOffset(): number {
    this.checkPosition();
    if (this.startOffsets === null) {
      return -1;
    } else {
      return (this.startOffsets[this.positionIndex + this.i]! + this.lengths![this.positionIndex + this.i]!) | 0;
    }
  }

  getPayload(): BytesRef | null {
    this.checkPosition();
    if (this.payloadIndex === null || this.payload.length === 0) {
      return null;
    } else {
      return this.payload;
    }
  }

  freq(): number {
    this.checkDoc();
    return this.termFreq;
  }

  docID(): number {
    return this.doc;
  }

  nextDoc(): number {
    if (this.doc === -1 && (this.liveDocs === null || this.liveDocs.get(0))) {
      return (this.doc = 0);
    } else {
      return (this.doc = PostingsEnum.NO_MORE_DOCS);
    }
  }

  advance(target: number): number {
    return this.slowAdvance(target);
  }

  cost(): number {
    return 1;
  }
}
