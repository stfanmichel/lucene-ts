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

// Port of org.apache.lucene.codecs.compressing.CompressingStoredFieldsReader (Lucene 5.2.1).
//
// Deviations: longs that are data (stored long/double values, timestamps) are bigint; file pointers (maxPointer,
// numChunks, numDirtyChunks) are numbers; the field and index file try-with-resources are try/finally; Java's
// anonymous DataInput for documents sliced over several chunks is a named class.

import { AssertionError, EOFException, IllegalArgumentException } from "../../errors.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { FieldInfos } from "../../index/FieldInfos.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import { StoredFieldVisitorStatus, type StoredFieldVisitor } from "../../index/StoredFieldVisitor.js";
import { AlreadyClosedException } from "../../store/AlreadyClosedException.js";
import { ByteArrayDataInput } from "../../store/ByteArrayDataInput.js";
import { DataInput } from "../../store/DataInput.js";
import type { Directory } from "../../store/Directory.js";
import type { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { ArrayUtil } from "../../util/ArrayUtil.js";
import { BitUtil } from "../../util/BitUtil.js";
import { BytesRef } from "../../util/BytesRef.js";
import { IntsRef } from "../../util/IntsRef.js";
import { IOUtils } from "../../util/IOUtils.js";
import { Float, Double } from "../../util/JavaNumbers.js";
import { lassert } from "../../util/assertions.js";
import { PackedInts } from "../../util/packed/PackedInts.js";
import { CodecUtil } from "../CodecUtil.js";
import { StoredFieldsReader } from "../StoredFieldsReader.js";
import type { CompressionMode } from "./CompressionMode.js";
import { CompressingStoredFieldsIndexReader } from "./CompressingStoredFieldsIndexReader.js";
import { CompressingStoredFieldsWriter as W } from "./CompressingStoredFieldsWriter.js";
import type { Decompressor } from "./Decompressor.js";

/** {@link StoredFieldsReader} impl for CompressingStoredFieldsFormat. */
export class CompressingStoredFieldsReader extends StoredFieldsReader {
  private readonly version: number;
  private readonly fieldInfos: FieldInfos;
  private readonly indexReader: CompressingStoredFieldsIndexReader;
  private readonly maxPointer: number;
  private readonly fieldsStream: IndexInput;
  private readonly chunkSize: number;
  private readonly packedIntsVersion: number;
  private readonly compressionMode: CompressionMode;
  private readonly decompressor: Decompressor;
  private readonly numDocs: number;
  private readonly merging: boolean;
  private readonly state: BlockState;
  private readonly numChunks: number; // number of compressed blocks written
  private readonly numDirtyChunks: number; // number of incomplete compressed blocks written
  private closed: boolean;

  /** Sole constructor (public one) or the clone constructor (private in Java, selected by the first argument). */
  constructor(reader: CompressingStoredFieldsReader, merging: boolean);
  constructor(d: Directory, si: SegmentInfo, segmentSuffix: string, fn: FieldInfos, context: IOContext, formatName: string, compressionMode: CompressionMode);
  constructor(
    a: CompressingStoredFieldsReader | Directory,
    b: boolean | SegmentInfo,
    segmentSuffix?: string,
    fn?: FieldInfos,
    context?: IOContext,
    formatName?: string,
    compressionMode?: CompressionMode,
  ) {
    super();
    if (a instanceof CompressingStoredFieldsReader) {
      // clone
      const reader = a;
      this.version = reader.version;
      this.fieldInfos = reader.fieldInfos;
      this.fieldsStream = reader.fieldsStream.clone();
      this.indexReader = reader.indexReader.clone();
      this.maxPointer = reader.maxPointer;
      this.chunkSize = reader.chunkSize;
      this.packedIntsVersion = reader.packedIntsVersion;
      this.compressionMode = reader.compressionMode;
      this.decompressor = reader.decompressor.clone();
      this.numDocs = reader.numDocs;
      this.numChunks = reader.numChunks;
      this.numDirtyChunks = reader.numDirtyChunks;
      this.merging = b as boolean;
      this.state = new BlockState(this);
      this.closed = false;
      return;
    }
    const d = a;
    const si = b as SegmentInfo;
    this.compressionMode = compressionMode!;
    const segment = si.name;
    let success = false;
    this.fieldInfos = fn!;
    this.numDocs = si.maxDoc();

    let version = -1;
    let maxPointer = -1;
    let indexReader: CompressingStoredFieldsIndexReader | null = null;

    // Load the index into memory
    const indexName = IndexFileNames.segmentFileName(segment, segmentSuffix!, W.FIELDS_INDEX_EXTENSION)!;
    const indexStream = d.openChecksumInput(indexName, context!);
    try {
      let priorE: unknown = null;
      try {
        const codecNameIdx = formatName! + W.CODEC_SFX_IDX;
        version = CodecUtil.checkIndexHeader(indexStream, codecNameIdx, W.VERSION_START, W.VERSION_CURRENT, si.getId()!, segmentSuffix!);
        lassert(() => CodecUtil.indexHeaderLength(codecNameIdx, segmentSuffix!) === indexStream.getFilePointer());
        indexReader = new CompressingStoredFieldsIndexReader(indexStream, si);
        maxPointer = Number(indexStream.readVLong());
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(indexStream, priorE);
      }
    } finally {
      indexStream.close();
    }

    this.version = version;
    this.maxPointer = maxPointer;
    this.indexReader = indexReader!;

    // Open the data file and read metadata
    const fieldsStreamFN = IndexFileNames.segmentFileName(segment, segmentSuffix!, W.FIELDS_EXTENSION)!;
    // fields are final in Java; TS needs them definitely assigned
    let fieldsStream!: IndexInput;
    let chunkSize = 0;
    let packedIntsVersion = 0;
    let decompressor!: Decompressor;
    let numChunks = 0;
    let numDirtyChunks = 0;
    try {
      fieldsStream = d.openInput(fieldsStreamFN, context!);
      const codecNameDat = formatName! + W.CODEC_SFX_DAT;
      const fieldsVersion = CodecUtil.checkIndexHeader(fieldsStream, codecNameDat, W.VERSION_START, W.VERSION_CURRENT, si.getId()!, segmentSuffix!);
      if (version !== fieldsVersion) {
        throw new CorruptIndexException("Version mismatch between stored fields index and data: " + version + " != " + fieldsVersion, fieldsStream);
      }
      lassert(() => CodecUtil.indexHeaderLength(codecNameDat, segmentSuffix!) === fieldsStream.getFilePointer());

      chunkSize = fieldsStream.readVInt();
      packedIntsVersion = fieldsStream.readVInt();
      decompressor = compressionMode!.newDecompressor();
      this.merging = false;
      this.chunkSize = chunkSize;
      this.packedIntsVersion = packedIntsVersion;
      this.decompressor = decompressor;
      this.fieldsStream = fieldsStream;
      this.state = new BlockState(this);

      if (version >= W.VERSION_CHUNK_STATS) {
        fieldsStream.seek(maxPointer);
        numChunks = Number(fieldsStream.readVLong());
        numDirtyChunks = Number(fieldsStream.readVLong());
        if (numDirtyChunks > numChunks) {
          throw new CorruptIndexException("invalid chunk counts: dirty=" + numDirtyChunks + ", total=" + numChunks, fieldsStream);
        }
      } else {
        numChunks = numDirtyChunks = -1;
      }
      this.numChunks = numChunks;
      this.numDirtyChunks = numDirtyChunks;

      // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least
      // verify proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap
      // and can detect some forms of corruption such as file truncation.
      CodecUtil.retrieveChecksum(fieldsStream);
      this.closed = false;
      success = true;
    } finally {
      if (!success) {
        // `this` may be incompletely constructed: close the stream if it was opened
        IOUtils.closeWhileHandlingException(fieldsStream);
      }
    }
  }

  /** @throws AlreadyClosedException if this FieldsReader is closed */
  private ensureOpen(): void {
    if (this.closed) {
      throw new AlreadyClosedException("this FieldsReader is closed");
    }
  }

  /** Close the underlying {@link IndexInput}s. */
  close(): void {
    if (!this.closed) {
      IOUtils.close(this.fieldsStream);
      this.closed = true;
    }
  }

  private static readField(input: DataInput, visitor: StoredFieldVisitor, info: FieldInfo, bits: number): void {
    switch (bits & W.TYPE_MASK) {
      case W.BYTE_ARR: {
        const length = input.readVInt();
        const data = new Uint8Array(length);
        input.readBytes(data, 0, length);
        visitor.binaryField(info, data);
        break;
      }
      case W.STRING: {
        const length = input.readVInt();
        const data = new Uint8Array(length);
        input.readBytes(data, 0, length);
        visitor.stringField(info, data);
        break;
      }
      case W.NUMERIC_INT:
        visitor.intField(info, input.readZInt());
        break;
      case W.NUMERIC_FLOAT:
        visitor.floatField(info, CompressingStoredFieldsReader.readZFloat(input));
        break;
      case W.NUMERIC_LONG:
        visitor.longField(info, CompressingStoredFieldsReader.readTLong(input));
        break;
      case W.NUMERIC_DOUBLE:
        visitor.doubleField(info, CompressingStoredFieldsReader.readZDouble(input));
        break;
      default:
        throw new AssertionError("Unknown type flag: " + bits.toString(16));
    }
  }

  private static skipField(input: DataInput, bits: number): void {
    switch (bits & W.TYPE_MASK) {
      case W.BYTE_ARR:
      case W.STRING: {
        const length = input.readVInt();
        input.skipBytes(length);
        break;
      }
      case W.NUMERIC_INT:
        input.readZInt();
        break;
      case W.NUMERIC_FLOAT:
        CompressingStoredFieldsReader.readZFloat(input);
        break;
      case W.NUMERIC_LONG:
        CompressingStoredFieldsReader.readTLong(input);
        break;
      case W.NUMERIC_DOUBLE:
        CompressingStoredFieldsReader.readZDouble(input);
        break;
      default:
        throw new AssertionError("Unknown type flag: " + bits.toString(16));
    }
  }

  /**
   * Reads a float in a variable-length format. Reads between one and five bytes. Small integral values typically take
   * fewer bytes.
   * @internal package-private in Java
   */
  static readZFloat(input: DataInput): number {
    const b = input.readByte() & 0xff;
    if (b === 0xff) {
      // negative value
      return Float.intBitsToFloat(input.readInt());
    } else if ((b & 0x80) !== 0) {
      // small integer [0..125]
      return (b & 0x7f) - 1;
    } else {
      // positive float
      const bits = (b << 24) | ((input.readShort() & 0xffff) << 8) | (input.readByte() & 0xff);
      return Float.intBitsToFloat(bits);
    }
  }

  /**
   * Reads a double in a variable-length format. Reads between one and nine bytes. Small integral values typically take
   * fewer bytes.
   * @internal package-private in Java
   */
  static readZDouble(input: DataInput): number {
    const b = input.readByte() & 0xff;
    if (b === 0xff) {
      // negative value
      return Double.longBitsToDouble(input.readLong());
    } else if (b === 0xfe) {
      // float
      return Float.intBitsToFloat(input.readInt());
    } else if ((b & 0x80) !== 0) {
      // small integer [0..124]
      return (b & 0x7f) - 1;
    } else {
      const bits =
        (BigInt(b) << 56n) |
        (BigInt(input.readInt() >>> 0) << 24n) |
        (BigInt(input.readShort() & 0xffff) << 8n) |
        BigInt(input.readByte() & 0xff);
      return Double.longBitsToDouble(BigInt.asIntN(64, bits));
    }
  }

  /**
   * Reads a long in a variable-length format. Reads between one and nine bytes. Small
   * values typically take fewer bytes.
   * @internal package-private in Java
   */
  static readTLong(input: DataInput): bigint {
    const header = input.readByte() & 0xff;

    let bits = BigInt(header & 0x1f);
    if ((header & 0x20) !== 0) {
      // continuation bit
      bits = BigInt.asIntN(64, bits | (input.readVLong() << 5n));
    }

    let l = BitUtil.zigZagDecode(bits);

    switch (header & W.DAY_ENCODING) {
      case W.SECOND_ENCODING:
        l = BigInt.asIntN(64, l * W.SECOND);
        break;
      case W.HOUR_ENCODING:
        l = BigInt.asIntN(64, l * W.HOUR);
        break;
      case W.DAY_ENCODING:
        l = BigInt.asIntN(64, l * W.DAY);
        break;
      case 0:
        // uncompressed
        break;
      default:
        throw new AssertionError();
    }

    return l;
  }

  /** @internal Package-private in Java: a serialized document, its fields count and its length. */
  static SerializedDocument = class SerializedDocument {
    // Serialized document data, to be read from this input
    readonly in_: DataInput;
    // Length of the serialized document
    readonly length: number;
    // Number of stored fields
    readonly numStoredFields: number;

    constructor(input: DataInput, length: number, numStoredFields: number) {
      this.in_ = input;
      this.length = length;
      this.numStoredFields = numStoredFields;
    }
  };

  /** @internal */
  _fieldsStream(): IndexInput {
    return this.fieldsStream;
  }
  /** @internal */
  _numDocs(): number {
    return this.numDocs;
  }
  /** @internal */
  _chunkSize(): number {
    return this.chunkSize;
  }
  /** @internal */
  _packedIntsVersion(): number {
    return this.packedIntsVersion;
  }
  /** @internal */
  _decompressor(): Decompressor {
    return this.decompressor;
  }
  /** @internal */
  _merging(): boolean {
    return this.merging;
  }

  /** @internal Package-private in Java. */
  document(docID: number): InstanceType<typeof CompressingStoredFieldsReader.SerializedDocument> {
    if (this.state.contains(docID) === false) {
      this.fieldsStream.seek(this.indexReader.getStartPointer(docID));
      this.state.reset(docID);
    }
    lassert(() => this.state.contains(docID));
    return this.state.document(docID);
  }

  visitDocument(docID: number, visitor: StoredFieldVisitor): void {
    const doc = this.document(docID);

    for (let fieldIDX = 0; fieldIDX < doc.numStoredFields; fieldIDX++) {
      const infoAndBits = BigInt.asUintN(64, doc.in_.readVLong());
      const fieldNumber = Number(BigInt.asIntN(32, infoAndBits >> BigInt(W.TYPE_BITS)));
      const fieldInfo = this.fieldInfos.fieldInfo(fieldNumber);

      const bits = Number(infoAndBits & BigInt(W.TYPE_MASK));
      lassert(() => bits <= W.NUMERIC_DOUBLE, () => "bits=" + bits.toString(16));

      switch (visitor.needsField(fieldInfo!)) {
        case StoredFieldVisitorStatus.YES:
          CompressingStoredFieldsReader.readField(doc.in_, visitor, fieldInfo!, bits);
          break;
        case StoredFieldVisitorStatus.NO:
          CompressingStoredFieldsReader.skipField(doc.in_, bits);
          break;
        case StoredFieldVisitorStatus.STOP:
          return;
      }
    }
  }

  clone(): StoredFieldsReader {
    this.ensureOpen();
    return new CompressingStoredFieldsReader(this, false);
  }

  override getMergeInstance(): StoredFieldsReader {
    this.ensureOpen();
    return new CompressingStoredFieldsReader(this, true);
  }

  /** @internal */
  getVersion(): number {
    return this.version;
  }

  /** @internal */
  getCompressionMode(): CompressionMode {
    return this.compressionMode;
  }

  /** @internal */
  getIndexReader(): CompressingStoredFieldsIndexReader {
    return this.indexReader;
  }

  /** @internal */
  getMaxPointer(): number {
    return this.maxPointer;
  }

  /** @internal */
  getFieldsStream(): IndexInput {
    return this.fieldsStream;
  }

  /** @internal */
  getChunkSize(): number {
    return this.chunkSize;
  }

  /** @internal */
  getNumChunks(): number {
    return this.numChunks;
  }

  /** @internal */
  getNumDirtyChunks(): number {
    return this.numDirtyChunks;
  }

  /** @internal */
  getPackedIntsVersion(): number {
    return this.packedIntsVersion;
  }

  ramBytesUsed(): number {
    return this.indexReader.ramBytesUsed();
  }

  getChildResources(): readonly Accountable[] {
    return [Accountables.namedAccountable("stored field index", this.indexReader)];
  }

  checkIntegrity(): void {
    CodecUtil.checksumEntireFile(this.fieldsStream);
  }

  override toString(): string {
    return "CompressingStoredFieldsReader(mode=" + this.compressionMode + ",chunksize=" + this.chunkSize + ")";
  }
}

/** Reads a (sliced) document that spans several decompressed chunks. */
class SlicedDocumentInput extends DataInput {
  private decompressed: number;

  constructor(
    private readonly r: CompressingStoredFieldsReader,
    private readonly bytes: BytesRef,
    private readonly length: number,
  ) {
    super();
    this.decompressed = bytes.length;
  }

  private fillBuffer(): void {
    lassert(() => this.decompressed <= this.length);
    if (this.decompressed === this.length) {
      throw new EOFException();
    }
    const toDecompress = Math.min(this.length - this.decompressed, this.r._chunkSize());
    this.r._decompressor().decompress(this.r._fieldsStream(), toDecompress, 0, toDecompress, this.bytes);
    this.decompressed += toDecompress;
  }

  readByte(): number {
    if (this.bytes.length === 0) {
      this.fillBuffer();
    }
    --this.bytes.length;
    return this.bytes.bytes[this.bytes.offset++]!;
  }

  readBytes(b: Uint8Array, offset: number, len: number): void {
    while (len > this.bytes.length) {
      b.set(this.bytes.bytes.subarray(this.bytes.offset, this.bytes.offset + this.bytes.length), offset);
      len -= this.bytes.length;
      offset += this.bytes.length;
      this.fillBuffer();
    }
    b.set(this.bytes.bytes.subarray(this.bytes.offset, this.bytes.offset + len), offset);
    this.bytes.offset += len;
    this.bytes.length -= len;
  }
}

class BlockState {
  private docBase = 0;
  private chunkDocs = 0;

  // whether the block has been sliced, this happens for large documents
  private sliced = false;

  private offsets: Int32Array = IntsRef.EMPTY_INTS;
  private numStoredFields: Int32Array = IntsRef.EMPTY_INTS;

  // the start pointer at which you can read the compressed documents
  private startPointer = 0;

  private readonly spare = new BytesRef();
  private readonly bytes = new BytesRef();

  constructor(private readonly r: CompressingStoredFieldsReader) {}

  contains(docID: number): boolean {
    return docID >= this.docBase && docID < this.docBase + this.chunkDocs;
  }

  /** Reset this block so that it stores state for the block that contains the given doc id. */
  reset(docID: number): void {
    let success = false;
    try {
      this.doReset(docID);
      success = true;
    } finally {
      if (success === false) {
        // if the read failed, set chunkDocs to 0 so that it does not contain any docs anymore and is not reused. This
        // should only happen with corrupted indices.
        this.chunkDocs = 0;
      }
    }
  }

  private doReset(docID: number): void {
    const fieldsStream = this.r._fieldsStream();
    this.docBase = fieldsStream.readVInt();
    const token = fieldsStream.readVInt();
    this.chunkDocs = token >>> 1;
    if (this.contains(docID) === false || this.docBase + this.chunkDocs > this.r._numDocs()) {
      throw new CorruptIndexException(
        "Corrupted: docID=" + docID + ", docBase=" + this.docBase + ", chunkDocs=" + this.chunkDocs + ", numDocs=" + this.r._numDocs(),
        fieldsStream,
      );
    }

    this.sliced = (token & 1) !== 0;

    this.offsets = ArrayUtil.grow(this.offsets, this.chunkDocs + 1);
    this.numStoredFields = ArrayUtil.grow(this.numStoredFields, this.chunkDocs);

    if (this.chunkDocs === 1) {
      this.numStoredFields[0] = fieldsStream.readVInt();
      this.offsets[1] = fieldsStream.readVInt();
    } else {
      // Number of stored fields per document
      const bitsPerStoredFields = fieldsStream.readVInt();
      if (bitsPerStoredFields === 0) {
        this.numStoredFields.fill(fieldsStream.readVInt(), 0, this.chunkDocs);
      } else if (bitsPerStoredFields > 31) {
        throw new CorruptIndexException("bitsPerStoredFields=" + bitsPerStoredFields, fieldsStream);
      } else {
        const it = PackedInts.getReaderIteratorNoHeader(fieldsStream, PackedInts.Format.PACKED, this.r._packedIntsVersion(), this.chunkDocs, bitsPerStoredFields, 1);
        for (let i = 0; i < this.chunkDocs; ++i) {
          this.numStoredFields[i] = Number(BigInt.asIntN(32, it.next()));
        }
      }

      // The stream encodes the length of each document and we decode it into a list of monotonically increasing
      // offsets
      const bitsPerLength = fieldsStream.readVInt();
      if (bitsPerLength === 0) {
        const length = fieldsStream.readVInt();
        for (let i = 0; i < this.chunkDocs; ++i) {
          this.offsets[1 + i] = (1 + i) * length;
        }
      } else if (bitsPerStoredFields > 31) {
        throw new CorruptIndexException("bitsPerLength=" + bitsPerLength, fieldsStream);
      } else {
        const it = PackedInts.getReaderIteratorNoHeader(fieldsStream, PackedInts.Format.PACKED, this.r._packedIntsVersion(), this.chunkDocs, bitsPerLength, 1);
        for (let i = 0; i < this.chunkDocs; ++i) {
          this.offsets[i + 1] = Number(BigInt.asIntN(32, it.next()));
        }
        for (let i = 0; i < this.chunkDocs; ++i) {
          this.offsets[i + 1] += this.offsets[i]!;
        }
      }

      // Additional validation: only the empty document has a serialized length of 0
      for (let i = 0; i < this.chunkDocs; ++i) {
        const len = this.offsets[i + 1]! - this.offsets[i]!;
        const storedFields = this.numStoredFields[i]!;
        if ((len === 0) !== (storedFields === 0)) {
          throw new CorruptIndexException("length=" + len + ", numStoredFields=" + storedFields, fieldsStream);
        }
      }
    }

    this.startPointer = fieldsStream.getFilePointer();

    if (this.r._merging()) {
      const totalLength = this.offsets[this.chunkDocs]!;
      // decompress eagerly
      if (this.sliced) {
        this.bytes.offset = this.bytes.length = 0;
        for (let decompressed = 0; decompressed < totalLength; ) {
          const toDecompress = Math.min(totalLength - decompressed, this.r._chunkSize());
          this.r._decompressor().decompress(fieldsStream, toDecompress, 0, toDecompress, this.spare);
          this.bytes.bytes = ArrayUtil.grow(this.bytes.bytes, this.bytes.length + this.spare.length);
          this.bytes.bytes.set(this.spare.bytes.subarray(this.spare.offset, this.spare.offset + this.spare.length), this.bytes.length);
          this.bytes.length += this.spare.length;
          decompressed += toDecompress;
        }
      } else {
        this.r._decompressor().decompress(fieldsStream, totalLength, 0, totalLength, this.bytes);
      }
      if (this.bytes.length !== totalLength) {
        throw new CorruptIndexException("Corrupted: expected chunk size = " + totalLength + ", got " + this.bytes.length, fieldsStream);
      }
    }
  }

  /** Get the serialized representation of the given docID. This docID has to be contained in the current block. */
  document(docID: number): InstanceType<typeof CompressingStoredFieldsReader.SerializedDocument> {
    if (this.contains(docID) === false) {
      throw new IllegalArgumentException();
    }

    const fieldsStream = this.r._fieldsStream();
    const index = docID - this.docBase;
    const offset = this.offsets[index]!;
    const length = this.offsets[index + 1]! - offset;
    const totalLength = this.offsets[this.chunkDocs]!;
    const numStoredFields = this.numStoredFields[index]!;

    let documentInput: DataInput;
    if (length === 0) {
      // empty
      documentInput = new ByteArrayDataInput();
    } else if (this.r._merging()) {
      // already decompressed
      documentInput = new ByteArrayDataInput(this.bytes.bytes, this.bytes.offset + offset, length);
    } else if (this.sliced) {
      fieldsStream.seek(this.startPointer);
      this.r._decompressor().decompress(fieldsStream, this.r._chunkSize(), offset, Math.min(length, this.r._chunkSize() - offset), this.bytes);
      documentInput = new SlicedDocumentInput(this.r, this.bytes, length);
    } else {
      fieldsStream.seek(this.startPointer);
      this.r._decompressor().decompress(fieldsStream, totalLength, offset, length, this.bytes);
      lassert(() => this.bytes.length === length);
      documentInput = new ByteArrayDataInput(this.bytes.bytes, this.bytes.offset, this.bytes.length);
    }

    return new CompressingStoredFieldsReader.SerializedDocument(documentInput, length, numStoredFields);
  }
}
