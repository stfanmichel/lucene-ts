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

// Port of org.apache.lucene.index.StandardDirectoryReader (Lucene 5.2.1) -- read side only.
// Not ported: IndexWriter-backed (NRT) readers: open(IndexWriter, SegmentInfos, applyAllDeletes), doOpenFromWriter,
// doOpenIfChanged(IndexWriter, boolean), the writer/applyAllDeletes fields. The reader is always "no writer".

import { IOException, UnsupportedOperationException } from "../errors.js";
import type { Directory } from "../store/Directory.js";
import { IOContext } from "../store/IOContext.js";
import { lassert } from "../util/assertions.js";
import { IOUtils } from "../util/IOUtils.js";
import { DirectoryReader } from "./DirectoryReader.js";
import { IndexCommit } from "./IndexCommit.js";
import type { LeafReader } from "./LeafReader.js";
import { FindSegmentsFile, SegmentInfos } from "./SegmentInfos.js";
import { SegmentReader } from "./SegmentReader.js";
import { IllegalStateException } from "../errors.js";

/** Default implementation of {@link DirectoryReader}. */
export class StandardDirectoryReader extends DirectoryReader {
  private readonly segmentInfos: SegmentInfos;

  /** package private constructor, called only from static open() methods */
  constructor(directory: Directory, readers: LeafReader[], sis: SegmentInfos) {
    super(directory, readers);
    this.segmentInfos = sis;
  }

  /** called from DirectoryReader.open(...) methods */
  static openStandard(directory: Directory, commit: IndexCommit | null): DirectoryReader {
    return new (class extends FindSegmentsFile<DirectoryReader> {
      protected doBody(segmentFileName: string): DirectoryReader {
        const sis = SegmentInfos.readCommit(directory, segmentFileName);
        const readers: (SegmentReader | undefined)[] = new Array<SegmentReader | undefined>(sis.size());
        let success = false;
        try {
          for (let i = sis.size() - 1; i >= 0; i--) {
            readers[i] = new SegmentReader(sis.info(i), IOContext.READ);
          }

          // This may throw CorruptIndexException if there are too many docs, so it must be inside try clause so we close readers in that case:
          const reader = new StandardDirectoryReader(directory, readers as SegmentReader[], sis);
          success = true;

          return reader;
        } finally {
          if (!success) {
            IOUtils.closeWhileHandlingException(readers.filter((r): r is SegmentReader => r !== undefined));
          }
        }
      }
    })(directory).run(commit);
  }

  /** Reopen with the given infos, sharing the unchanged segment readers of oldReaders. */
  private static openWithOld(directory: Directory, infos: SegmentInfos, oldReaders: readonly LeafReader[] | null): DirectoryReader {
    // we put the old SegmentReaders in a map, that allows us to lookup a reader using its segment name
    const segmentReaders = new Map<string, number>();

    if (oldReaders !== null) {
      // create a Map SegmentName->SegmentReader
      for (let i = 0, c = oldReaders.length; i < c; i++) {
        const sr = oldReaders[i] as SegmentReader;
        segmentReaders.set(sr.getSegmentName(), i);
      }
    }

    const newReaders: (SegmentReader | null)[] = new Array<SegmentReader | null>(infos.size()).fill(null);

    for (let i = infos.size() - 1; i >= 0; i--) {
      const commitInfo = infos.info(i);

      // find SegmentReader for this segment
      const oldReaderIndex = segmentReaders.get(commitInfo.info.name);
      let oldReader: SegmentReader | null;
      if (oldReaderIndex === undefined) {
        // this is a new segment, no old SegmentReader can be reused
        oldReader = null;
      } else {
        // there is an old reader for this segment - we'll try to reopen it
        oldReader = oldReaders![oldReaderIndex] as SegmentReader;
      }

      // Make a best effort to detect when the app illegally "rm -rf" their index while a reader was open and then called openIfChanged:
      let success = false;
      try {
        let newReader: SegmentReader;
        if (oldReader === null || commitInfo.info.getUseCompoundFile() !== oldReader.getSegmentInfo().info.getUseCompoundFile()) {
          // this is a new reader; in case we hit an exception we can decRef it safely
          newReader = new SegmentReader(commitInfo, IOContext.READ);
          newReaders[i] = newReader;
        } else {
          if (oldReader.getSegmentInfo().getDelGen() === commitInfo.getDelGen() && oldReader.getSegmentInfo().getFieldInfosGen() === commitInfo.getFieldInfosGen()) {
            // No change; this reader will be shared between the old and the new one, so we must incRef it:
            oldReader.incRef();
            newReaders[i] = oldReader;
          } else {
            // Steal the ref returned by SegmentReader ctor:
            lassert(() => commitInfo.info.dir === oldReader!.getSegmentInfo().info.dir);

            // Make a best effort to detect when the app illegally "rm -rf" their index while a reader was open and then called openIfChanged:
            const illegalDocCountChange = commitInfo.info.maxDoc() !== oldReader.getSegmentInfo().info.maxDoc();
            const hasNeitherDeletionsNorUpdates = !commitInfo.hasDeletions() && !commitInfo.hasFieldUpdates();
            const deletesWereLost = commitInfo.getDelGen() === -1 && oldReader.getSegmentInfo().getDelGen() !== -1;
            if (illegalDocCountChange || hasNeitherDeletionsNorUpdates || deletesWereLost) {
              throw new IllegalStateException(
                "same segment " + commitInfo.info.name + " has invalid changes; likely you are re-opening a reader after illegally removing index files yourself and building a new index in their place.  Use IndexWriter.deleteAll or OpenMode.CREATE instead",
              );
            }

            if (oldReader.getSegmentInfo().getDelGen() === commitInfo.getDelGen()) {
              // only DV updates
              newReaders[i] = new SegmentReader(commitInfo, oldReader, oldReader.getLiveDocs(), oldReader.numDocs());
            } else {
              // both DV and liveDocs have changed
              newReaders[i] = new SegmentReader(commitInfo, oldReader);
            }
          }
        }
        success = true;
      } finally {
        if (!success) {
          StandardDirectoryReader.decRefWhileHandlingException(newReaders);
        }
      }
    }
    return new StandardDirectoryReader(directory, newReaders as SegmentReader[], infos);
  }

  private static decRefWhileHandlingException(readers: readonly (SegmentReader | null)[]): void {
    for (const reader of readers) {
      if (reader !== null) {
        try {
          reader.decRef();
        } catch {
          // ignore
        }
      }
    }
  }

  override toString(): string {
    let buffer = "StandardDirectoryReader(";
    const segmentsFile = this.segmentInfos.getSegmentsFileName();
    if (segmentsFile !== null) {
      buffer += segmentsFile + ":" + this.segmentInfos.getVersion();
    }
    for (const r of this.getSequentialSubReaders()) {
      buffer += " ";
      buffer += String(r);
    }
    buffer += ")";
    return buffer;
  }

  protected doOpenIfChanged(): DirectoryReader | null {
    return this.doOpenIfChangedCommitOrNull(null);
  }

  protected doOpenIfChangedCommit(commit: IndexCommit): DirectoryReader | null {
    return this.doOpenIfChangedCommitOrNull(commit);
  }

  private doOpenIfChangedCommitOrNull(commit: IndexCommit | null): DirectoryReader | null {
    this.ensureOpen();

    // If we were obtained by writer.getReader(), re-ask the writer to get a new reader (NRT): not supported here.
    return this.doOpenNoWriter(commit);
  }

  private doOpenNoWriter(commit: IndexCommit | null): DirectoryReader | null {
    if (commit === null) {
      if (this.isCurrent()) {
        return null;
      }
    } else {
      if (this.directory_ !== commit.getDirectory()) {
        throw new IOException("the specified commit does not match the specified Directory");
      }
      if (this.segmentInfos !== null && commit.getSegmentsFileName() === this.segmentInfos.getSegmentsFileName()) {
        return null;
      }
    }

    return this.doOpenFromCommit(commit);
  }

  private doOpenFromCommit(commit: IndexCommit | null): DirectoryReader {
    const self = this;
    return new (class extends FindSegmentsFile<DirectoryReader> {
      protected doBody(segmentFileName: string): DirectoryReader {
        const infos = SegmentInfos.readCommit(self.directory_, segmentFileName);
        return self.doOpenIfChangedInfos(infos);
      }
    })(this.directory_).run(commit);
  }

  /** @internal package-private in Java */
  doOpenIfChangedInfos(infos: SegmentInfos): DirectoryReader {
    return StandardDirectoryReader.openWithOld(this.directory_, infos, this.getSequentialSubReaders());
  }

  getVersion(): number {
    this.ensureOpen();
    return this.segmentInfos.getVersion();
  }

  /**
   * Check whether this IndexReader is still using the current (i.e., most recently committed) version of the index.
   * If a new commit has occurred, this reader is no longer current.
   */
  isCurrent(): boolean {
    this.ensureOpen();
    const sis = SegmentInfos.readLatestCommit(this.directory_);
    return sis.getVersion() === this.segmentInfos.getVersion();
  }

  protected doClose(): void {
    let firstExc: unknown = null;
    for (const r of this.getSequentialSubReaders()) {
      // try to close each reader, even if we get an exception
      try {
        r.decRef();
      } catch (t) {
        if (firstExc === null) {
          firstExc = t;
        }
      }
    }

    // Throw the first exception
    IOUtils.reThrow(firstExc);
  }

  getIndexCommit(): IndexCommit {
    this.ensureOpen();
    return new ReaderCommit(this.segmentInfos, this.directory_);
  }
}

/** @internal package-private in Java */
export class ReaderCommit extends IndexCommit {
  private readonly segmentsFileName: string;
  private readonly files: ReadonlySet<string>;
  private readonly dir: Directory;
  private readonly generation: number;
  private readonly userData: ReadonlyMap<string, string>;
  private readonly segmentCount: number;

  constructor(infos: SegmentInfos, dir: Directory) {
    super();
    this.segmentsFileName = infos.getSegmentsFileName()!;
    this.dir = dir;
    this.userData = infos.getUserData();
    this.files = infos.files(true);
    this.generation = infos.getGeneration();
    this.segmentCount = infos.size();
  }

  override toString(): string {
    return "DirectoryReader.ReaderCommit(" + this.segmentsFileName + ")";
  }

  getSegmentCount(): number {
    return this.segmentCount;
  }

  getSegmentsFileName(): string {
    return this.segmentsFileName;
  }

  getFileNames(): ReadonlySet<string> {
    return this.files;
  }

  getDirectory(): Directory {
    return this.dir;
  }

  getGeneration(): number {
    return this.generation;
  }

  isDeleted(): boolean {
    return false;
  }

  getUserData(): ReadonlyMap<string, string> {
    return this.userData;
  }

  delete(): void {
    throw new UnsupportedOperationException("This IndexCommit does not support deletions");
  }
}

DirectoryReader.setStandardFactory({
  open: (directory, commit) => StandardDirectoryReader.openStandard(directory, commit),
  readerCommit: (infos, dir) => new ReaderCommit(infos, dir),
});
