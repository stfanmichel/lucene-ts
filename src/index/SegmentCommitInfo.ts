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

// Port of org.apache.lucene.index.SegmentCommitInfo (Lucene 5.2.1).
//
// Deviations: generations (long in Java) are numbers; package-private members are public with @internal; the
// getters returning Collections.unmodifiable* views return the live collections typed as read-only.

import { IllegalArgumentException } from "../errors.js";
import type { Directory } from "../store/Directory.js";
import type { SegmentInfo } from "./SegmentInfo.js";

/**
 * Embeds a [read-only] SegmentInfo and adds per-commit fields.
 */
export class SegmentCommitInfo {
  /** The {@link SegmentInfo} that we wrap. */
  readonly info: SegmentInfo;

  // How many deleted docs in the segment:
  private delCount: number;

  // Generation number of the live docs file (-1 if there are no deletes yet):
  private delGen: number;

  // Normally 1 + delGen, unless an exception was hit on last attempt to write:
  private nextWriteDelGen: number;

  // Generation number of the FieldInfos (-1 if there are no updates)
  private fieldInfosGen: number;

  // Normally 1 + fieldInfosGen, unless an exception was hit on last attempt to write
  private nextWriteFieldInfosGen: number;

  // Generation number of the DocValues (-1 if there are no updates)
  private docValuesGen: number;

  // Normally 1 + dvGen, unless an exception was hit on last attempt to write
  private nextWriteDocValuesGen: number;

  // Track the per-field DocValues update files
  private readonly dvUpdatesFiles: Map<number, Set<string>> = new Map();

  // TODO should we add .files() to FieldInfosFormat, like we have on LiveDocsFormat?
  // track the fieldInfos update files
  private readonly fieldInfosFiles: Set<string> = new Set();

  // Deprecated: only used to read pre-4.9 style updates files (gen -> files)
  private readonly genUpdatesFiles: Map<number, Set<string>> = new Map();

  private sizeInBytes_ = -1;

  /**
   * Sole constructor.
   *
   * @param info {@link SegmentInfo} that we wrap
   * @param delCount number of deleted documents in this segment
   * @param delGen deletion generation number (used to name deletion files)
   * @param fieldInfosGen FieldInfos generation number (used to name field-infos files)
   * @param docValuesGen DocValues generation number (used to name doc-values updates files)
   */
  constructor(info: SegmentInfo, delCount: number, delGen: number, fieldInfosGen: number, docValuesGen: number) {
    this.info = info;
    this.delCount = delCount;
    this.delGen = delGen;
    this.nextWriteDelGen = delGen === -1 ? 1 : delGen + 1;
    this.fieldInfosGen = fieldInfosGen;
    this.nextWriteFieldInfosGen = fieldInfosGen === -1 ? 1 : fieldInfosGen + 1;
    this.docValuesGen = docValuesGen;
    this.nextWriteDocValuesGen = docValuesGen === -1 ? 1 : docValuesGen + 1;
  }

  /** @deprecated Only used to read 4.0-4.8 style generational updates (gen -> files). */
  setGenUpdatesFiles(genUpdatesFiles: ReadonlyMap<number, ReadonlySet<string>>): void {
    this.genUpdatesFiles.clear();
    for (const [k, v] of genUpdatesFiles) {
      const set = new Set<string>();
      for (const file of v) {
        // rename the file if it belongs to this segment (e.g. a segment name was changed by IW)
        set.add(this.info.namedForThisSegment(file));
      }
      this.genUpdatesFiles.set(k, set);
    }
  }

  /** Returns the per-field DocValues updates files. */
  getDocValuesUpdatesFiles(): ReadonlyMap<number, ReadonlySet<string>> {
    return this.dvUpdatesFiles;
  }

  /** Sets the DocValues updates file names, per field number. Does not deep clone the map. */
  setDocValuesUpdatesFiles(dvUpdatesFiles: ReadonlyMap<number, ReadonlySet<string>>): void {
    this.dvUpdatesFiles.clear();
    for (const [k, v] of dvUpdatesFiles) {
      const set = new Set<string>();
      for (const file of v) {
        set.add(this.info.namedForThisSegment(file));
      }
      this.dvUpdatesFiles.set(k, set);
    }
  }

  /** Returns the FieldInfos file names. */
  getFieldInfosFiles(): ReadonlySet<string> {
    return this.fieldInfosFiles;
  }

  /** Sets the FieldInfos file names. */
  setFieldInfosFiles(fieldInfosFiles: ReadonlySet<string>): void {
    this.fieldInfosFiles.clear();
    for (const file of fieldInfosFiles) {
      this.fieldInfosFiles.add(this.info.namedForThisSegment(file));
    }
  }

  /** @internal Called when we succeed in writing deletes */
  advanceDelGen(): void {
    this.delGen = this.nextWriteDelGen;
    this.nextWriteDelGen = this.delGen + 1;
    this.sizeInBytes_ = -1;
  }

  /** @internal Called if there was an exception while writing deletes, so that we don't try to write to the same file more than once. */
  advanceNextWriteDelGen(): void {
    this.nextWriteDelGen++;
  }

  /** @internal */
  getNextWriteDelGen(): number {
    return this.nextWriteDelGen;
  }

  /** @internal */
  setNextWriteDelGen(v: number): void {
    this.nextWriteDelGen = v;
  }

  /** @internal Called when we succeed in writing a new FieldInfos generation. */
  advanceFieldInfosGen(): void {
    this.fieldInfosGen = this.nextWriteFieldInfosGen;
    this.nextWriteFieldInfosGen = this.fieldInfosGen + 1;
    this.sizeInBytes_ = -1;
  }

  /** @internal Called if there was an exception while writing a new generation of FieldInfos. */
  advanceNextWriteFieldInfosGen(): void {
    this.nextWriteFieldInfosGen++;
  }

  /** @internal */
  getNextWriteFieldInfosGen(): number {
    return this.nextWriteFieldInfosGen;
  }

  /** @internal */
  setNextWriteFieldInfosGen(v: number): void {
    this.nextWriteFieldInfosGen = v;
  }

  /** @internal Called when we succeed in writing a new DocValues generation. */
  advanceDocValuesGen(): void {
    this.docValuesGen = this.nextWriteDocValuesGen;
    this.nextWriteDocValuesGen = this.docValuesGen + 1;
    this.sizeInBytes_ = -1;
  }

  /** @internal Called if there was an exception while writing a new generation of DocValues updates. */
  advanceNextWriteDocValuesGen(): void {
    this.nextWriteDocValuesGen++;
  }

  /** @internal */
  getNextWriteDocValuesGen(): number {
    return this.nextWriteDocValuesGen;
  }

  /** @internal */
  setNextWriteDocValuesGen(v: number): void {
    this.nextWriteDocValuesGen = v;
  }

  /** Returns total size in bytes of all files for this segment. */
  sizeInBytes(): number {
    if (this.sizeInBytes_ === -1) {
      let sum = 0;
      for (const fileName of this.files()) {
        sum += this.info.dir.fileLength(fileName);
      }
      this.sizeInBytes_ = sum;
    }
    return this.sizeInBytes_;
  }

  /** Returns all files in use by this segment. */
  files(): Set<string> {
    // Start from the wrapped info's files:
    const files = new Set<string>(this.info.files());

    // TODO we could rely on TrackingDir.getCreatedFiles() (like we do for updates) and then maybe even be able to remove LiveDocsFormat.files().

    // Must separately add any live docs files:
    this.info.getCodec()!.liveDocsFormat().files(this, files);

    // must separately add any field updates files
    for (const updateFiles of this.genUpdatesFiles.values()) {
      for (const f of updateFiles) files.add(f);
    }

    // must separately add any DV updates files
    for (const updatefiles of this.dvUpdatesFiles.values()) {
      for (const f of updatefiles) files.add(f);
    }

    // must separately add fieldInfos files
    for (const f of this.fieldInfosFiles) files.add(f);

    return files;
  }

  // NOTE: only used in-RAM by IW to track buffered deletes; this is never written to/read from the Directory
  private bufferedDeletesGen = 0;

  /** @internal */
  getBufferedDeletesGen(): number {
    return this.bufferedDeletesGen;
  }

  /** @internal */
  setBufferedDeletesGen(v: number): void {
    this.bufferedDeletesGen = v;
    this.sizeInBytes_ = -1;
  }

  /** Returns true if there are any deletions for the segment at this commit. */
  hasDeletions(): boolean {
    return this.delGen !== -1;
  }

  /** Returns true if there are any field (DV or Postings) updates for the segment at this commit. */
  hasFieldUpdates(): boolean {
    return this.fieldInfosGen !== -1;
  }

  /** Returns the next available generation number of the FieldInfos files. */
  getNextFieldInfosGen(): number {
    return this.nextWriteFieldInfosGen;
  }

  /** Returns the generation number of the field infos file or -1 if there are no field updates yet. */
  getFieldInfosGen(): number {
    return this.fieldInfosGen;
  }

  /** Returns the next available generation number of the DocValues files. */
  getNextDocValuesGen(): number {
    return this.nextWriteDocValuesGen;
  }

  /** Returns the generation number of the DocValues file or -1 if there are no doc-values updates yet. */
  getDocValuesGen(): number {
    return this.docValuesGen;
  }

  /** Returns the next available generation number of the live docs file. */
  getNextDelGen(): number {
    return this.nextWriteDelGen;
  }

  /** Returns generation number of the live docs file or -1 if there are no deletes yet. */
  getDelGen(): number {
    return this.delGen;
  }

  /** Returns the number of deleted docs in the segment. */
  getDelCount(): number {
    return this.delCount;
  }

  /** @internal */
  setDelCount(delCount: number): void {
    if (delCount < 0 || delCount > this.info.maxDoc()) {
      throw new IllegalArgumentException("invalid delCount=" + delCount + " (maxDoc=" + this.info.maxDoc() + ")");
    }
    this.delCount = delCount;
  }

  toString(): string;
  /** @deprecated Java's toString(Directory, int); the directory is ignored. */
  toString(dir: Directory, pendingDelCount: number): string;
  /** Returns a description of this segment; pendingDelCount is added to the delete count. */
  toString(pendingDelCount: number): string;
  toString(a?: Directory | number, b?: number): string {
    const pendingDelCount = typeof a === "number" ? a : b === undefined ? 0 : b;
    let s = this.info.toString(this.delCount + pendingDelCount);
    if (this.delGen !== -1) {
      s += ":delGen=" + this.delGen;
    }
    if (this.fieldInfosGen !== -1) {
      s += ":fieldInfosGen=" + this.fieldInfosGen;
    }
    if (this.docValuesGen !== -1) {
      s += ":dvGen=" + this.docValuesGen;
    }
    return s;
  }

  clone(): SegmentCommitInfo {
    const other = new SegmentCommitInfo(this.info, this.delCount, this.delGen, this.fieldInfosGen, this.docValuesGen);
    // Not clear that we need to carry over nextWriteDelGen (i.e. do we ever clone after a failed write and before the
    // next successful write?), but just do it to be safe:
    other.nextWriteDelGen = this.nextWriteDelGen;
    other.nextWriteFieldInfosGen = this.nextWriteFieldInfosGen;
    other.nextWriteDocValuesGen = this.nextWriteDocValuesGen;

    // deep clone
    for (const [k, v] of this.genUpdatesFiles) {
      other.genUpdatesFiles.set(k, new Set(v));
    }

    // deep clone
    for (const [k, v] of this.dvUpdatesFiles) {
      other.dvUpdatesFiles.set(k, new Set(v));
    }

    for (const f of this.fieldInfosFiles) other.fieldInfosFiles.add(f);

    return other;
  }
}
