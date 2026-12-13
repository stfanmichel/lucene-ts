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

// Port of org.apache.lucene.codecs.blocktree.Lucene40BlockTreeTermsReader (Lucene 5.2.1 backward-codecs).
// Deviations: sizes and file pointers are numbers; the TreeMap of fields is a Map iterated in String.compareTo order;
// Java's `in` field is `termsIn`; the Lucene40 terms dict does not support auto-prefix terms nor Intersect (needs automata).

import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import type { Terms } from "../../index/Terms.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { lassert } from "../../util/assertions.js";
import { BytesRef } from "../../util/BytesRef.js";
import { IOUtils } from "../../util/IOUtils.js";
import { ByteSequenceOutputs } from "../../util/fst/ByteSequenceOutputs.js";
import type { Outputs } from "../../util/fst/Outputs.js";
import { CodecUtil } from "../CodecUtil.js";
import { FieldsProducer } from "../FieldsProducer.js";
import type { PostingsReaderBase } from "../PostingsReaderBase.js";
import { Lucene40FieldReader } from "./Lucene40FieldReader.js";

/**
 * A block-based terms index and dictionary that assigns terms to variable length blocks according to how they share
 * prefixes (Lucene 4.x on-disk format, versions 0..4). This is the READ side only.
 * @lucene.experimental
 * @deprecated Only for 4.x backcompat
 */
export class Lucene40BlockTreeTermsReader extends FieldsProducer {
  /** Extension of terms file */
  static readonly TERMS_EXTENSION = "tim";
  static readonly TERMS_CODEC_NAME = "BLOCK_TREE_TERMS_DICT";

  /** Initial terms format. */
  static readonly VERSION_START = 0;
  /** Append-only */
  static readonly VERSION_APPEND_ONLY = 1;
  /** Meta data as array */
  static readonly VERSION_META_ARRAY = 2;
  /** checksums */
  static readonly VERSION_CHECKSUM = 3;
  /** min/max term */
  static readonly VERSION_MIN_MAX_TERMS = 4;
  /** Current terms format. */
  static readonly VERSION_CURRENT = Lucene40BlockTreeTermsReader.VERSION_MIN_MAX_TERMS;

  /** Extension of terms index file */
  static readonly TERMS_INDEX_EXTENSION = "tip";
  static readonly TERMS_INDEX_CODEC_NAME = "BLOCK_TREE_TERMS_INDEX";
  static readonly OUTPUT_FLAGS_NUM_BITS = 2;
  static readonly OUTPUT_FLAGS_MASK = 0x3;
  static readonly OUTPUT_FLAG_IS_FLOOR = 0x1;
  static readonly OUTPUT_FLAG_HAS_TERMS = 0x2;
  static readonly FST_OUTPUTS: Outputs<BytesRef> = ByteSequenceOutputs.getSingleton();
  static readonly NO_OUTPUT: BytesRef = Lucene40BlockTreeTermsReader.FST_OUTPUTS.getNoOutput();

  // Open input to the main terms dict file (_X.tib)
  readonly termsIn!: IndexInput;

  // Reads the terms dict entries, to gather state to produce DocsEnum on demand
  readonly postingsReader: PostingsReaderBase;

  private fields = new Map<string, Lucene40FieldReader>();

  /** File offset where the directory starts in the terms file. */
  private dirOffset = 0;

  /** File offset where the directory starts in the index file. */
  private indexDirOffset = 0;

  readonly segment: string;

  readonly version!: number;

  /** Sole constructor. */
  constructor(postingsReader: PostingsReaderBase, state: SegmentReadState) {
    super();
    this.postingsReader = postingsReader;

    this.segment = state.segmentInfo.name;
    const termsFileName = IndexFileNames.segmentFileName(this.segment, state.segmentSuffix, Lucene40BlockTreeTermsReader.TERMS_EXTENSION);
    (this as { termsIn: IndexInput }).termsIn = state.directory.openInput(termsFileName, state.context);
    const termsIn = this.termsIn;

    let success = false;
    let indexIn: IndexInput | null = null;

    try {
      (this as { version: number }).version = this.readHeader(termsIn);
      const indexFileName = IndexFileNames.segmentFileName(this.segment, state.segmentSuffix, Lucene40BlockTreeTermsReader.TERMS_INDEX_EXTENSION);
      indexIn = state.directory.openInput(indexFileName, state.context);
      const indexVersion = this.readIndexHeader(indexIn);
      if (indexVersion !== this.version) {
        throw new CorruptIndexException("mixmatched version files: " + termsIn + "=" + this.version + "," + indexIn + "=" + indexVersion, indexIn);
      }

      // verify
      if (this.version >= Lucene40BlockTreeTermsReader.VERSION_CHECKSUM) {
        CodecUtil.checksumEntireFile(indexIn);
      }

      // Have PostingsReader init itself
      postingsReader.init(termsIn, state);

      // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least
      // verify proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap
      // and can detect some forms of corruption such as file truncation.
      if (this.version >= Lucene40BlockTreeTermsReader.VERSION_CHECKSUM) {
        CodecUtil.retrieveChecksum(termsIn);
      }

      // Read per-field details
      this.dirOffset = this.seekDir(termsIn, this.dirOffset);
      this.indexDirOffset = this.seekDir(indexIn, this.indexDirOffset);

      const numFields = termsIn.readVInt();
      if (numFields < 0) {
        throw new CorruptIndexException("invalid numFields: " + numFields, termsIn);
      }

      for (let i = 0; i < numFields; i++) {
        const field = termsIn.readVInt();
        const numTerms = Number(termsIn.readVLong());
        if (numTerms <= 0) {
          throw new CorruptIndexException("Illegal numTerms for field number: " + field, termsIn);
        }
        const numBytes = termsIn.readVInt();
        if (numBytes < 0) {
          throw new CorruptIndexException("invalid rootCode for field number: " + field + ", numBytes=" + numBytes, termsIn);
        }
        const rootCode = new BytesRef(new Uint8Array(numBytes));
        termsIn.readBytes(rootCode.bytes, 0, numBytes);
        rootCode.length = numBytes;
        const fieldInfo: FieldInfo | null = state.fieldInfos.fieldInfo(field);
        if (fieldInfo === null) {
          throw new CorruptIndexException("invalid field number: " + field, termsIn);
        }
        const sumTotalTermFreq = fieldInfo.getIndexOptions() === IndexOptions.DOCS ? -1 : Number(termsIn.readVLong());
        const sumDocFreq = Number(termsIn.readVLong());
        const docCount = termsIn.readVInt();
        const longsSize = this.version >= Lucene40BlockTreeTermsReader.VERSION_META_ARRAY ? termsIn.readVInt() : 0;
        if (longsSize < 0) {
          throw new CorruptIndexException("invalid longsSize for field: " + fieldInfo.name + ", longsSize=" + longsSize, termsIn);
        }
        let minTerm: BytesRef | null;
        let maxTerm: BytesRef | null;
        if (this.version >= Lucene40BlockTreeTermsReader.VERSION_MIN_MAX_TERMS) {
          minTerm = Lucene40BlockTreeTermsReader.readBytesRef(termsIn);
          maxTerm = Lucene40BlockTreeTermsReader.readBytesRef(termsIn);
        } else {
          minTerm = maxTerm = null;
        }
        if (docCount < 0 || docCount > state.segmentInfo.maxDoc()) {
          // #docs with field must be <= #docs
          throw new CorruptIndexException("invalid docCount: " + docCount + " maxDoc: " + state.segmentInfo.maxDoc(), termsIn);
        }
        if (sumDocFreq < docCount) {
          // #postings must be >= #docs with field
          throw new CorruptIndexException("invalid sumDocFreq: " + sumDocFreq + " docCount: " + docCount, termsIn);
        }
        if (sumTotalTermFreq !== -1 && sumTotalTermFreq < sumDocFreq) {
          // #positions must be >= #postings
          throw new CorruptIndexException("invalid sumTotalTermFreq: " + sumTotalTermFreq + " sumDocFreq: " + sumDocFreq, termsIn);
        }
        const indexStartFP = Number(indexIn.readVLong());
        const previous = this.fields.get(fieldInfo.name);
        this.fields.set(
          fieldInfo.name,
          new Lucene40FieldReader(this, fieldInfo, numTerms, rootCode, sumTotalTermFreq, sumDocFreq, docCount, indexStartFP, longsSize, indexIn, minTerm, maxTerm),
        );
        if (previous !== undefined) {
          throw new CorruptIndexException("duplicate field: " + fieldInfo.name, termsIn);
        }
      }
      indexIn.close();

      success = true;
    } finally {
      if (!success) {
        // this.close() will close in:
        IOUtils.closeWhileHandlingException(indexIn, this);
      }
    }
  }

  private static readBytesRef(input: IndexInput): BytesRef {
    const bytes = new BytesRef();
    bytes.length = input.readVInt();
    bytes.bytes = new Uint8Array(bytes.length);
    input.readBytes(bytes.bytes, 0, bytes.length);
    return bytes;
  }

  /** Reads terms file header. */
  private readHeader(input: IndexInput): number {
    const version = CodecUtil.checkHeader(input, Lucene40BlockTreeTermsReader.TERMS_CODEC_NAME, Lucene40BlockTreeTermsReader.VERSION_START, Lucene40BlockTreeTermsReader.VERSION_CURRENT);
    if (version < Lucene40BlockTreeTermsReader.VERSION_APPEND_ONLY) {
      this.dirOffset = Number(input.readLong());
    }
    return version;
  }

  /** Reads index file header. */
  private readIndexHeader(input: IndexInput): number {
    const version = CodecUtil.checkHeader(input, Lucene40BlockTreeTermsReader.TERMS_INDEX_CODEC_NAME, Lucene40BlockTreeTermsReader.VERSION_START, Lucene40BlockTreeTermsReader.VERSION_CURRENT);
    if (version < Lucene40BlockTreeTermsReader.VERSION_APPEND_ONLY) {
      this.indexDirOffset = Number(input.readLong());
    }
    return version;
  }

  /** Seek {@code input} to the directory offset (the new offset is returned; Java mutates its by-value parameter only). */
  private seekDir(input: IndexInput, dirOffset: number): number {
    if (this.version >= Lucene40BlockTreeTermsReader.VERSION_CHECKSUM) {
      input.seek(input.length() - CodecUtil.footerLength() - 8);
      dirOffset = Number(input.readLong());
    } else if (this.version >= Lucene40BlockTreeTermsReader.VERSION_APPEND_ONLY) {
      input.seek(input.length() - 8);
      dirOffset = Number(input.readLong());
    }
    input.seek(dirOffset);
    return dirOffset;
  }

  close(): void {
    try {
      IOUtils.close(this.termsIn ?? null, this.postingsReader);
    } finally {
      // Clear so refs to terms index is GCable even if app hangs onto us:
      this.fields.clear();
    }
  }

  private sortedNames(): string[] {
    // TreeMap order: String.compareTo = UTF-16 code unit order = default JS string order
    return Array.from(this.fields.keys()).sort();
  }

  [Symbol.iterator](): Iterator<string> {
    return this.sortedNames()[Symbol.iterator]();
  }

  terms(field: string): Terms | null {
    lassert(() => field !== null);
    return this.fields.get(field) ?? null;
  }

  size(): number {
    return this.fields.size;
  }

  // for debugging
  brToString(b: BytesRef | null): string {
    if (b === null) {
      return "null";
    } else {
      try {
        return b.utf8ToString() + " " + b;
      } catch {
        return b.toString();
      }
    }
  }

  ramBytesUsed(): number {
    let sizeInBytes = this.postingsReader.ramBytesUsed();
    for (const reader of this.fields.values()) {
      sizeInBytes += reader.ramBytesUsed();
    }
    return sizeInBytes;
  }

  getChildResources(): readonly Accountable[] {
    const sorted = new Map<string, Accountable>();
    for (const k of this.sortedNames()) sorted.set(k, this.fields.get(k)!);
    return [...Accountables.namedAccountables("field", sorted), Accountables.namedAccountable("delegate", this.postingsReader)];
  }

  checkIntegrity(): void {
    if (this.version >= Lucene40BlockTreeTermsReader.VERSION_CHECKSUM) {
      // term dictionary
      CodecUtil.checksumEntireFile(this.termsIn);

      // postings
      this.postingsReader.checkIntegrity();
    }
  }

  override toString(): string {
    return this.constructor.name + "(fields=" + this.fields.size + ",delegate=" + this.postingsReader + ")";
  }
}
