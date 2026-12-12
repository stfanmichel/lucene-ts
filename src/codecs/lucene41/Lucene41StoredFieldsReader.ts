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
// Port of org.apache.lucene.codecs.lucene41.Lucene41StoredFieldsReader (Lucene 5.2.1, backward-codecs).
//
// Deviations: longs that are data (stored long/double values) are bigint; file pointers are numbers; the try/finally
// replaces Java's explicit stream handling; Java's anonymous DataInput for documents sliced over several chunks is a
// named class; the format/segment-suffix constructor arguments are kept.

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
import { BytesRef } from "../../util/BytesRef.js";
import { IntsRef } from "../../util/IntsRef.js";
import { IOUtils } from "../../util/IOUtils.js";
import { Float, Double } from "../../util/JavaNumbers.js";
import { lassert } from "../../util/assertions.js";
import { PackedInts } from "../../util/packed/PackedInts.js";
import { CodecUtil } from "../CodecUtil.js";
import { StoredFieldsReader } from "../StoredFieldsReader.js";
import type { CompressionMode } from "../compressing/CompressionMode.js";
import type { Decompressor } from "../compressing/Decompressor.js";
import { Lucene41StoredFieldsIndexReader } from "./Lucene41StoredFieldsIndexReader.js";

/**
 * {@link StoredFieldsReader} impl for {@code Lucene41StoredFieldsFormat}.
 * @deprecated only for reading old segments
 */
export class Lucene41StoredFieldsReader extends StoredFieldsReader {
  // Do not reuse the decompression buffer when there is more than 32kb to decompress
  static readonly BUFFER_REUSE_THRESHOLD = 1 << 15;

  static readonly STRING = 0x00;
  static readonly BYTE_ARR = 0x01;
  static readonly NUMERIC_INT = 0x02;
  static readonly NUMERIC_FLOAT = 0x03;
  static readonly NUMERIC_LONG = 0x04;
  static readonly NUMERIC_DOUBLE = 0x05;

  static readonly CODEC_SFX_IDX = "Index";
  static readonly CODEC_SFX_DAT = "Data";

  static readonly TYPE_BITS = PackedInts.bitsRequired(BigInt(Lucene41StoredFieldsReader.NUMERIC_DOUBLE));
  static readonly TYPE_MASK = Number(PackedInts.maxValue(Lucene41StoredFieldsReader.TYPE_BITS));

  static readonly VERSION_START = 0;
  static readonly VERSION_BIG_CHUNKS = 1;
  static readonly VERSION_CHECKSUM = 2;
  static readonly VERSION_CURRENT = Lucene41StoredFieldsReader.VERSION_CHECKSUM;

  /** Extension of stored fields file */
  static readonly FIELDS_EXTENSION = "fdt";

  /** Extension of stored fields index file */
  static readonly FIELDS_INDEX_EXTENSION = "fdx";

  private readonly version: number;
  private readonly fieldInfos: FieldInfos;
  private readonly indexReader: Lucene41StoredFieldsIndexReader;
  private readonly maxPointer: number;
  private readonly fieldsStream: IndexInput;
  private readonly chunkSize: number;
  private readonly packedIntsVersion: number;
  private readonly compressionMode: CompressionMode;
  private readonly decompressor: Decompressor;
  private readonly numDocs: number;
  private readonly merging: boolean;
  private readonly state: BlockState;
  private closed: boolean;

  /** Sole constructor (public one) or the clone constructor (private in Java, selected by the first argument). */
  constructor(reader: Lucene41StoredFieldsReader, merging: boolean);
  constructor(d: Directory, si: SegmentInfo, segmentSuffix: string, fn: FieldInfos, context: IOContext, formatName: string, compressionMode: CompressionMode);
  constructor(
    a: Lucene41StoredFieldsReader | Directory,
    b: boolean | SegmentInfo,
    segmentSuffix?: string,
    fn?: FieldInfos,
    context?: IOContext,
    formatName?: string,
    compressionMode?: CompressionMode,
  ) {
    super();
    if (a instanceof Lucene41StoredFieldsReader) {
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
    let indexStream: ReturnType<Directory["openChecksumInput"]> | null = null;
    // fields are final in Java; TS needs them definitely assigned
    let fieldsStream: IndexInput | null = null;
    try {
      const indexStreamFN = IndexFileNames.segmentFileName(segment, segmentSuffix!, Lucene41StoredFieldsReader.FIELDS_INDEX_EXTENSION)!;
      const fieldsStreamFN = IndexFileNames.segmentFileName(segment, segmentSuffix!, Lucene41StoredFieldsReader.FIELDS_EXTENSION)!;
      // Load the index into memory
      indexStream = d.openChecksumInput(indexStreamFN, context!);
      const codecNameIdx = formatName! + Lucene41StoredFieldsReader.CODEC_SFX_IDX;
      this.version = CodecUtil.checkHeader(indexStream, codecNameIdx, Lucene41StoredFieldsReader.VERSION_START, Lucene41StoredFieldsReader.VERSION_CURRENT);
      lassert(() => CodecUtil.headerLength(codecNameIdx) === indexStream!.getFilePointer());
      this.indexReader = new Lucene41StoredFieldsIndexReader(indexStream, si);

      let maxPointer = -1;

      if (this.version >= Lucene41StoredFieldsReader.VERSION_CHECKSUM) {
        maxPointer = Number(indexStream.readVLong());
        CodecUtil.checkFooter(indexStream);
      } else {
        CodecUtil.checkEOF(indexStream);
      }
      indexStream.close();
      indexStream = null;

      // Open the data file and read metadata
      fieldsStream = d.openInput(fieldsStreamFN, context!);
      this.fieldsStream = fieldsStream;
      if (this.version >= Lucene41StoredFieldsReader.VERSION_CHECKSUM) {
        if (maxPointer + CodecUtil.footerLength() !== fieldsStream.length()) {
          throw new CorruptIndexException("Invalid fieldsStream maxPointer (file truncated?): maxPointer=" + maxPointer + ", length=" + fieldsStream.length(), fieldsStream);
        }
      } else {
        maxPointer = fieldsStream.length();
      }
      this.maxPointer = maxPointer;
      const codecNameDat = formatName! + Lucene41StoredFieldsReader.CODEC_SFX_DAT;
      const fieldsVersion = CodecUtil.checkHeader(fieldsStream, codecNameDat, Lucene41StoredFieldsReader.VERSION_START, Lucene41StoredFieldsReader.VERSION_CURRENT);
      if (this.version !== fieldsVersion) {
        throw new CorruptIndexException("Version mismatch between stored fields index and data: " + this.version + " != " + fieldsVersion, fieldsStream);
      }
      lassert(() => CodecUtil.headerLength(codecNameDat) === fieldsStream!.getFilePointer());

      if (this.version >= Lucene41StoredFieldsReader.VERSION_BIG_CHUNKS) {
        this.chunkSize = fieldsStream.readVInt();
      } else {
        this.chunkSize = -1;
      }
      this.packedIntsVersion = fieldsStream.readVInt();
      this.decompressor = compressionMode!.newDecompressor();
      this.merging = false;
      this.state = new BlockState(this);
      this.closed = false;

      if (this.version >= Lucene41StoredFieldsReader.VERSION_CHECKSUM) {
        // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least
        // verify proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap
        // and can detect some forms of corruption such as file truncation.
        CodecUtil.retrieveChecksum(fieldsStream);
      }

      success = true;
    } finally {
      if (!success) {
        // `this` may be incompletely constructed: close what was opened (Java: IOUtils.closeWhileHandlingException(this, indexStream))
        IOUtils.closeWhileHandlingException(fieldsStream, indexStream);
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
    const C = Lucene41StoredFieldsReader;
    switch (bits & C.TYPE_MASK) {
      case C.BYTE_ARR: {
        const length = input.readVInt();
        const data = new Uint8Array(length);
        input.readBytes(data, 0, length);
        visitor.binaryField(info, data);
        break;
      }
      case C.STRING: {
        const length = input.readVInt();
        const data = new Uint8Array(length);
        input.readBytes(data, 0, length);
        visitor.stringField(info, data);
        break;
      }
      case C.NUMERIC_INT:
        visitor.intField(info, input.readInt());
        break;
      case C.NUMERIC_FLOAT:
        visitor.floatField(info, Float.intBitsToFloat(input.readInt()));
        break;
      case C.NUMERIC_LONG:
        visitor.longField(info, input.readLong());
        break;
      case C.NUMERIC_DOUBLE:
        visitor.doubleField(info, Double.longBitsToDouble(input.readLong()));
        break;
      default:
        throw new AssertionError("Unknown type flag: " + bits.toString(16));
    }
  }

  private static skipField(input: DataInput, bits: number): void {
    const C = Lucene41StoredFieldsReader;
    switch (bits & C.TYPE_MASK) {
      case C.BYTE_ARR:
      case C.STRING: {
        const length = input.readVInt();
        input.skipBytes(length);
        break;
      }
      case C.NUMERIC_INT:
      case C.NUMERIC_FLOAT:
        input.readInt();
        break;
      case C.NUMERIC_LONG:
      case C.NUMERIC_DOUBLE:
        input.readLong();
        break;
      default:
        throw new AssertionError("Unknown type flag: " + bits.toString(16));
    }
  }

  /** @internal Package-private in Java. */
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
  /** @internal */
  _version(): number {
    return this.version;
  }

  /** @internal Package-private in Java. */
  document(docID: number): SerializedDocument {
    if (this.state.contains(docID) === false) {
      this.fieldsStream.seek(this.indexReader.getStartPointer(docID));
      this.state.reset(docID);
    }
    lassert(() => this.state.contains(docID));
    return this.state.document(docID);
  }

  visitDocument(docID: number, visitor: StoredFieldVisitor): void {
    const C = Lucene41StoredFieldsReader;
    const doc = this.document(docID);

    for (let fieldIDX = 0; fieldIDX < doc.numStoredFields; fieldIDX++) {
      const infoAndBits = BigInt.asUintN(64, doc.in_.readVLong());
      const fieldNumber = Number(BigInt.asIntN(32, infoAndBits >> BigInt(C.TYPE_BITS)));
      const fieldInfo = this.fieldInfos.fieldInfo(fieldNumber);

      const bits = Number(infoAndBits & BigInt(C.TYPE_MASK));
      if (bits < 0 || bits > C.NUMERIC_DOUBLE) {
        throw new CorruptIndexException("Invalid bits: " + bits.toString(16) + ", docid=" + docID, doc.in_);
      }

      switch (visitor.needsField(fieldInfo!)) {
        case StoredFieldVisitorStatus.YES:
          Lucene41StoredFieldsReader.readField(doc.in_, visitor, fieldInfo!, bits);
          break;
        case StoredFieldVisitorStatus.NO:
          Lucene41StoredFieldsReader.skipField(doc.in_, bits);
          break;
        case StoredFieldVisitorStatus.STOP:
          return;
      }
    }
  }

  clone(): StoredFieldsReader {
    this.ensureOpen();
    return new Lucene41StoredFieldsReader(this, false);
  }

  override getMergeInstance(): StoredFieldsReader {
    this.ensureOpen();
    return new Lucene41StoredFieldsReader(this, true);
  }

  ramBytesUsed(): number {
    return this.indexReader.ramBytesUsed();
  }

  getChildResources(): readonly Accountable[] {
    return [Accountables.namedAccountable("stored field index", this.indexReader)];
  }

  checkIntegrity(): void {
    if (this.version >= Lucene41StoredFieldsReader.VERSION_CHECKSUM) {
      CodecUtil.checksumEntireFile(this.fieldsStream);
    }
  }

  override toString(): string {
    return "Lucene41StoredFieldsReader(mode=" + this.compressionMode + ",chunksize=" + this.chunkSize + ")";
  }
}

/**
 * A serialized document, you need to decode its input in order to get an actual Document.
 */
class SerializedDocument {
  constructor(
    // the serialized data
    readonly in_: DataInput,
    // the number of bytes on which the document is encoded
    readonly length: number,
    // the number of stored fields
    readonly numStoredFields: number,
  ) {}
}

/** Reads a (sliced) document that spans several decompressed chunks. */
class SlicedDocumentInput extends DataInput {
  private decompressed: number;

  constructor(
    private readonly r: Lucene41StoredFieldsReader,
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

  constructor(private readonly r: Lucene41StoredFieldsReader) {}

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
        // should help get consistent exceptions when trying to get several documents which are in the same corrupted
        // block since it will force the header to be decoded again
        this.chunkDocs = 0;
      }
    }
  }

  private doReset(docID: number): void {
    const fieldsStream = this.r._fieldsStream();
    this.docBase = fieldsStream.readVInt();
    this.chunkDocs = fieldsStream.readVInt();
    if (this.contains(docID) === false || this.docBase + this.chunkDocs > this.r._numDocs()) {
      throw new CorruptIndexException(
        "Corrupted: docID=" + docID + ", docBase=" + this.docBase + ", chunkDocs=" + this.chunkDocs + ", numDocs=" + this.r._numDocs(),
        fieldsStream,
      );
    }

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

    this.sliced = this.r._version() >= Lucene41StoredFieldsReader.VERSION_BIG_CHUNKS && this.offsets[this.chunkDocs]! >= 2 * this.r._chunkSize();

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
  document(docID: number): SerializedDocument {
    if (this.contains(docID) === false) {
      throw new IllegalArgumentException();
    }

    const fieldsStream = this.r._fieldsStream();
    const index = docID - this.docBase;
    const offset = this.offsets[index]!;
    const length = this.offsets[index + 1]! - offset;
    const totalLength = this.offsets[this.chunkDocs]!;
    const numStoredFields = this.numStoredFields[index]!;

    fieldsStream.seek(this.startPointer);

    let documentInput: DataInput;
    if (length === 0) {
      // empty
      documentInput = new ByteArrayDataInput();
    } else if (this.r._merging()) {
      // already decompressed
      documentInput = new ByteArrayDataInput(this.bytes.bytes, this.bytes.offset + offset, length);
    } else if (this.sliced) {
      this.r._decompressor().decompress(fieldsStream, this.r._chunkSize(), offset, Math.min(length, this.r._chunkSize() - offset), this.bytes);
      documentInput = new SlicedDocumentInput(this.r, this.bytes, length);
    } else {
      const bytes = totalLength <= Lucene41StoredFieldsReader.BUFFER_REUSE_THRESHOLD ? this.bytes : new BytesRef();
      this.r._decompressor().decompress(fieldsStream, totalLength, offset, length, bytes);
      lassert(() => bytes.length === length);
      documentInput = new ByteArrayDataInput(bytes.bytes, bytes.offset, bytes.length);
    }

    return new SerializedDocument(documentInput, length, numStoredFields);
  }
}
