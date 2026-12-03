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

// Port of org.apache.lucene.index.SegmentCoreReaders (Lucene 5.2.1).
// Deviations: CloseableThreadLocal is a single slot; the ref count is a plain number.

import type { FieldsProducer } from "../codecs/FieldsProducer.js";
import type { NormsProducer } from "../codecs/NormsProducer.js";
import type { StoredFieldsReader } from "../codecs/StoredFieldsReader.js";
import type { TermVectorsReader } from "../codecs/TermVectorsReader.js";
import { addSuppressed } from "../errors.js";
import { AlreadyClosedException } from "../store/AlreadyClosedException.js";
import type { Directory } from "../store/Directory.js";
import type { IOContext } from "../store/IOContext.js";
import { lassert } from "../util/assertions.js";
import { CloseableThreadLocal } from "../util/CloseableThreadLocal.js";
import { IOUtils } from "../util/IOUtils.js";
import type { FieldInfos } from "./FieldInfos.js";
import type { CoreClosedListener } from "./LeafReader.js";
import type { SegmentCommitInfo } from "./SegmentCommitInfo.js";
import { SegmentReadState } from "./SegmentReadState.js";
import type { SegmentReader } from "./SegmentReader.js";

/**
 * Holds core readers that are shared (unchanged) when SegmentReader is cloned or reopened
 * @internal package-private in Java
 */
export class SegmentCoreReaders {
  // Counts how many other readers share the core objects (freqStream, proxStream, tis, etc.) of this reader; when
  // coreRef drops to 0, these core objects may be closed. A given instance of SegmentReader may be closed, even though
  // it shares core objects with other SegmentReaders:
  private ref = 1;

  readonly fields!: FieldsProducer;
  readonly normsProducer!: NormsProducer | null;

  readonly fieldsReaderOrig!: StoredFieldsReader;
  readonly termVectorsReaderOrig!: TermVectorsReader | null;

  readonly cfsReader!: Directory | null;

  /** fieldinfos for this core: means gen=-1. this is the exact fieldinfos these codec components saw at write. in the case of DV updates, SR may hold a newer version. */
  readonly coreFieldInfos!: FieldInfos;

  readonly fieldsReaderLocal = new CloseableThreadLocal<StoredFieldsReader>(() => this.fieldsReaderOrig.clone());

  readonly termVectorsLocal = new CloseableThreadLocal<TermVectorsReader>(() =>
    this.termVectorsReaderOrig === null ? null : this.termVectorsReaderOrig.clone(),
  );

  private readonly coreClosedListeners = new Set<CoreClosedListener>();

  constructor(_owner: SegmentReader, dir: Directory, si: SegmentCommitInfo, context: IOContext) {
    const codec = si.info.getCodec()!;
    let cfsDir: Directory; // confusing name: if (cfs) it's the cfsdir, otherwise it's the segment's directory.
    let success = false;
    try {
      if (si.info.getUseCompoundFile()) {
        cfsDir = this.cfsReader = codec.compoundFormat().getCompoundReader(dir, si.info, context);
      } else {
        this.cfsReader = null;
        cfsDir = dir;
      }

      this.coreFieldInfos = codec.fieldInfosFormat().read(cfsDir, si.info, "", context);

      const segmentReadState = new SegmentReadState(cfsDir, si.info, this.coreFieldInfos, context);
      const format = codec.postingsFormat();
      // Ask codec for its Fields
      this.fields = format.fieldsProducer(segmentReadState);
      lassert(() => this.fields !== null);
      // ask codec for its Norms:
      // TODO: since we don't write any norms file if there are no norms, kinda jaky to assume the codec handles the case of no norms file at all gracefully?!

      if (this.coreFieldInfos.hasNorms()) {
        this.normsProducer = codec.normsFormat().normsProducer(segmentReadState);
        lassert(() => this.normsProducer !== null);
      } else {
        this.normsProducer = null;
      }

      this.fieldsReaderOrig = si.info.getCodec()!.storedFieldsFormat().fieldsReader(cfsDir, si.info, this.coreFieldInfos, context);

      if (this.coreFieldInfos.hasVectors()) {
        // open term vector files only as needed
        this.termVectorsReaderOrig = si.info.getCodec()!.termVectorsFormat().vectorsReader(cfsDir, si.info, this.coreFieldInfos, context);
      } else {
        this.termVectorsReaderOrig = null;
      }

      success = true;
    } finally {
      if (!success) {
        this.decRef();
      }
    }
  }

  getRefCount(): number {
    return this.ref;
  }

  incRef(): void {
    if (this.ref > 0) {
      this.ref++;
      return;
    }
    throw new AlreadyClosedException("SegmentCoreReaders is already closed");
  }

  decRef(): void {
    if (--this.ref === 0) {
      let th: unknown = null;
      try {
        IOUtils.close(
          this.termVectorsLocal,
          this.fieldsReaderLocal,
          this.fields ?? null,
          this.termVectorsReaderOrig ?? null,
          this.fieldsReaderOrig ?? null,
          this.cfsReader ?? null,
          this.normsProducer ?? null,
        );
      } catch (throwable) {
        th = throwable;
      } finally {
        this.notifyCoreClosedListeners(th);
      }
    }
  }

  private notifyCoreClosedListeners(th: unknown): void {
    for (const listener of Array.from(this.coreClosedListeners)) {
      // SegmentReader uses our instance as its coreCacheKey:
      try {
        listener.onClose(this);
      } catch (t) {
        if (th === null || th === undefined) {
          th = t;
        } else {
          addSuppressed(th, t);
        }
      }
    }
    IOUtils.reThrowUnchecked(th);
  }

  addCoreClosedListener(listener: CoreClosedListener): void {
    this.coreClosedListeners.add(listener);
  }

  removeCoreClosedListener(listener: CoreClosedListener): void {
    this.coreClosedListeners.delete(listener);
  }
}
