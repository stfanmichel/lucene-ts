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

// Port of org.apache.lucene.index.SegmentReader (Lucene 5.2.1).
// Deviations: the two package-private "clone" constructors (si, sr[, liveDocs, numDocs]) are merged into the second
// constructor overload (used by StandardDirectoryReader when reopening); toString(Directory,int) is
// SegmentCommitInfo.toString(pendingDelCount).

import type { DocValuesProducer } from "../codecs/DocValuesProducer.js";
import type { FieldsProducer } from "../codecs/FieldsProducer.js";
import type { NormsProducer } from "../codecs/NormsProducer.js";
import type { StoredFieldsReader } from "../codecs/StoredFieldsReader.js";
import type { TermVectorsReader } from "../codecs/TermVectorsReader.js";
import type { Directory } from "../store/Directory.js";
import { IOContext } from "../store/IOContext.js";
import { lassert } from "../util/assertions.js";
import type { Bits } from "../util/Bits.js";
import { CodecReader } from "./CodecReader.js";
import type { FieldInfos } from "./FieldInfos.js";
import type { CoreClosedListener } from "./LeafReader.js";
import type { SegmentCommitInfo } from "./SegmentCommitInfo.js";
import { SegmentCoreReaders } from "./SegmentCoreReaders.js";
import { SegmentDocValues } from "./SegmentDocValues.js";
import { SegmentDocValuesProducer } from "./SegmentDocValuesProducer.js";

/**
 * IndexReader implementation over a single segment.
 * <p>Instances pointing to the same segment (but with different deletes, etc) may share the same core data.</p>
 * @lucene.experimental
 */
export class SegmentReader extends CodecReader {
  private readonly si: SegmentCommitInfo;
  private liveDocs: Bits | null;

  // Normally set to si.maxDoc - si.delDocCount, unless we were created as an NRT reader from IW, in which case IW
  // tells us the number of live docs:
  private numDocs_: number;

  /** @internal package-private in Java */
  readonly core: SegmentCoreReaders;
  /** @internal package-private in Java */
  readonly segDocValues: SegmentDocValues;

  /** @internal package-private in Java */
  docValuesProducer: DocValuesProducer | null;
  /** @internal package-private in Java */
  fieldInfos: FieldInfos;

  /**
   * Constructs a new SegmentReader with a new core, or (second overload, package-private in Java) a reader sharing the
   * core of {@code sr} with the given live docs and number of live docs (the live docs are read from disk when omitted).
   */
  constructor(si: SegmentCommitInfo, context: IOContext);
  constructor(si: SegmentCommitInfo, sr: SegmentReader, liveDocs?: Bits | null, numDocs?: number);
  constructor(si: SegmentCommitInfo, b: IOContext | SegmentReader, liveDocs?: Bits | null, numDocs?: number) {
    super();
    this.si = si;
    if (!(b instanceof SegmentReader)) {
      this.core = new SegmentCoreReaders(this, si.info.dir, si, b);
      this.segDocValues = new SegmentDocValues();

      let success = false;
      const codec = si.info.getCodec()!;
      // init the fields so that doClose() (called on failure) sees consistent state
      let live: Bits | null = null;
      let nd = 0;
      let fis: FieldInfos | null = null;
      let dvp: DocValuesProducer | null = null;
      this.liveDocs = null;
      this.numDocs_ = 0;
      this.fieldInfos = undefined as unknown as FieldInfos;
      this.docValuesProducer = null;
      try {
        if (si.hasDeletions()) {
          // NOTE: the bitvector is stored using the regular directory, not cfs
          live = codec.liveDocsFormat().readLiveDocs(this.directory(), si, IOContext.READONCE);
        } else {
          lassert(() => si.getDelCount() === 0);
          live = null;
        }
        nd = si.info.maxDoc() - si.getDelCount();
        fis = this.initFieldInfos();
        this.fieldInfos = fis;
        dvp = this.initDocValuesProducer();
        success = true;
      } finally {
        // With lock-less commits, it's entirely possible (and fine) to hit a FileNotFound exception above. In this
        // case, we want to explicitly close any subset of things that were opened so that we don't have to wait for a
        // GC to do so.
        if (!success) {
          this.doClose();
        }
      }
      this.liveDocs = live;
      this.numDocs_ = nd;
      this.docValuesProducer = dvp;
    } else {
      const sr = b;
      if (liveDocs === undefined) {
        // SegmentReader(SegmentCommitInfo si, SegmentReader sr)
        liveDocs = si.info.getCodec()!.liveDocsFormat().readLiveDocs(si.info.dir, si, IOContext.READONCE);
        numDocs = si.info.maxDoc() - si.getDelCount();
      }
      this.liveDocs = liveDocs;
      this.numDocs_ = numDocs!;
      this.core = sr.core;
      this.core.incRef();
      this.segDocValues = sr.segDocValues;

      let success = false;
      this.fieldInfos = undefined as unknown as FieldInfos;
      this.docValuesProducer = null;
      try {
        this.fieldInfos = this.initFieldInfos();
        this.docValuesProducer = this.initDocValuesProducer();
        success = true;
      } finally {
        if (!success) {
          this.doClose();
        }
      }
    }
  }

  /** init most recent DocValues for the current commit */
  private initDocValuesProducer(): DocValuesProducer | null {
    const dir = this.core.cfsReader !== null ? this.core.cfsReader : this.si.info.dir;

    if (!this.fieldInfos.hasDocValues()) {
      return null;
    } else if (this.si.hasFieldUpdates()) {
      return new SegmentDocValuesProducer(this.si, dir, this.core.coreFieldInfos, this.fieldInfos, this.segDocValues);
    } else {
      // simple case, no DocValues updates
      return this.segDocValues.getDocValuesProducer(-1, this.si, dir, this.fieldInfos);
    }
  }

  /** init most recent FieldInfos for the current commit */
  private initFieldInfos(): FieldInfos {
    if (!this.si.hasFieldUpdates()) {
      return this.core.coreFieldInfos;
    } else {
      // updates always outside of CFS
      const fisFormat = this.si.info.getCodec()!.fieldInfosFormat();
      const segmentSuffix = this.si.getFieldInfosGen().toString(36);
      return fisFormat.read(this.si.info.dir, this.si.info, segmentSuffix, IOContext.READONCE);
    }
  }

  getLiveDocs(): Bits | null {
    this.ensureOpen();
    return this.liveDocs;
  }

  protected override doClose(): void {
    //System.out.println("SR.close seg=" + si);
    try {
      this.core.decRef();
    } finally {
      try {
        super.doClose();
      } finally {
        if (this.docValuesProducer instanceof SegmentDocValuesProducer) {
          this.segDocValues.decRef(this.docValuesProducer.dvGens);
        } else if (this.docValuesProducer !== null) {
          this.segDocValues.decRef([-1]);
        }
      }
    }
  }

  getFieldInfos(): FieldInfos {
    this.ensureOpen();
    return this.fieldInfos;
  }

  /** Expert: retrieve underlying SegmentCommitInfo. */
  numDocs(): number {
    // Don't call ensureOpen() here (it could affect performance)
    return this.numDocs_;
  }

  maxDoc(): number {
    // Don't call ensureOpen() here (it could affect performance)
    return this.si.info.maxDoc();
  }

  getTermVectorsReader(): TermVectorsReader | null {
    this.ensureOpen();
    return this.core.termVectorsLocal.get();
  }

  getFieldsReader(): StoredFieldsReader {
    this.ensureOpen();
    return this.core.fieldsReaderLocal.get()!;
  }

  getNormsReader(): NormsProducer | null {
    this.ensureOpen();
    return this.core.normsProducer;
  }

  getDocValuesReader(): DocValuesProducer | null {
    this.ensureOpen();
    return this.docValuesProducer;
  }

  getPostingsReader(): FieldsProducer {
    this.ensureOpen();
    return this.core.fields;
  }

  override toString(): string {
    // SegmentInfo.toString takes dir and number of *pending* deletions; so we reverse compute that here:
    return this.si.toString(this.si.info.maxDoc() - this.numDocs_ - this.si.getDelCount());
  }

  /** Return the name of the segment this reader is reading. */
  getSegmentName(): string {
    return this.si.info.name;
  }

  /** Return the SegmentInfoPerCommit of the segment this reader is reading. */
  getSegmentInfo(): SegmentCommitInfo {
    return this.si;
  }

  /** Returns the directory this index resides in. */
  directory(): Directory {
    // Don't ensureOpen here -- in certain cases, when a cloned/reopened reader needs to commit, it may call this method on the closed original reader
    return this.si.info.dir;
  }

  // This is necessary so that cloned SegmentReaders (which share the underlying postings data) will map to the same
  // entry for CachingWrapperFilter. See LUCENE-1579.
  override getCoreCacheKey(): object {
    // NOTE: if this ever changes, be sure to fix SegmentCoreReader.notifyCoreClosedListeners to match! Today it passes "this" as its coreCacheKey:
    return this.core;
  }

  override getCombinedCoreAndDeletesKey(): object {
    return this;
  }

  addCoreClosedListener(listener: CoreClosedListener): void {
    this.ensureOpen();
    this.core.addCoreClosedListener(listener);
  }

  removeCoreClosedListener(listener: CoreClosedListener): void {
    this.ensureOpen();
    this.core.removeCoreClosedListener(listener);
  }
}
