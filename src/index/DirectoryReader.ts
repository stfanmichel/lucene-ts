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

// Port of org.apache.lucene.index.DirectoryReader (Lucene 5.2.1) -- read side.
// Not ported: open(IndexWriter, applyAllDeletes) / openIfChanged(..., IndexWriter, ...) (NRT readers need IndexWriter).
// To avoid a circular import, StandardDirectoryReader registers itself with {@link DirectoryReader.setStandardFactory}
// when its module is loaded (it is loaded by "src/index.ts"; import "./StandardDirectoryReader.js" to use
// DirectoryReader.open without the barrel).

import { FileNotFoundException, IllegalStateException, NoSuchFileException } from "../errors.js";
import type { Directory } from "../store/Directory.js";
import { lassert } from "../util/assertions.js";
import { BaseCompositeReader } from "./BaseCompositeReader.js";
import { IndexCommit } from "./IndexCommit.js";
import { IndexFileNames } from "./IndexFileNames.js";
import type { LeafReader } from "./LeafReader.js";
import { SegmentInfos } from "./SegmentInfos.js";

/** What StandardDirectoryReader provides to the static methods of this class. @internal */
export interface StandardDirectoryReaderFactory {
  open(directory: Directory, commit: IndexCommit | null): DirectoryReader;
  readerCommit(infos: SegmentInfos, dir: Directory): IndexCommit;
}

let standardFactory: StandardDirectoryReaderFactory | null = null;

function factory(): StandardDirectoryReaderFactory {
  if (standardFactory === null) {
    throw new IllegalStateException('StandardDirectoryReader is not loaded: import "lucene-ts" (src/index.ts) or "./StandardDirectoryReader.js" first');
  }
  return standardFactory;
}

/**
 * DirectoryReader is an implementation of {@link CompositeReader} that can read indexes in a {@link Directory}.
 * <p>DirectoryReader instances are usually constructed with a call to one of the static <code>open()</code> methods,
 * e.g. {@link open}.</p>
 */
export abstract class DirectoryReader extends BaseCompositeReader<LeafReader> {
  /** The index directory. @internal protected in Java */
  protected readonly directory_: Directory;

  /** @internal registered by StandardDirectoryReader */
  static setStandardFactory(f: StandardDirectoryReaderFactory): void {
    standardFactory = f;
  }

  /**
   * Returns a IndexReader reading the index in the given Directory (or at the given {@link IndexCommit}).
   * @param directory the index directory
   * @param commit the commit point to open, or null for the latest
   * @throws IOException if there is a low-level IO error
   */
  static open(directory: Directory, commit: IndexCommit | null = null): DirectoryReader {
    return factory().open(directory, commit);
  }

  /**
   * If the index has changed since the provided reader was opened, open and return a new reader; else, return null.
   * The new reader, if not null, will be the same type of reader as the previous one. Use the optional commit to
   * reopen at that commit point. NOTE: you must close the old reader (not the new one) when you are done with it.
   */
  static openIfChanged(oldReader: DirectoryReader, commit: IndexCommit | null = null): DirectoryReader | null {
    const newReader = commit === null ? oldReader.doOpenIfChanged() : oldReader.doOpenIfChangedCommit(commit);
    lassert(() => newReader !== oldReader);
    return newReader;
  }

  /**
   * Returns all commit points that exist in the Directory. Normally, because the default deletion policy is
   * {@link KeepOnlyLastCommitDeletionPolicy}, there would be only one commit point. The commits are sorted by
   * generation (the oldest first).
   */
  static listCommits(dir: Directory): IndexCommit[] {
    const files = dir.listAll();

    const commits: IndexCommit[] = [];

    const latest = SegmentInfos.readLatestCommit(dir);
    const currentGen = latest.getGeneration();

    commits.push(factory().readerCommit(latest, dir));

    for (let i = 0; i < files.length; i++) {
      const fileName = files[i];

      if (fileName.startsWith(IndexFileNames.SEGMENTS) && fileName !== IndexFileNames.OLD_SEGMENTS_GEN && SegmentInfos.generationFromSegmentsFileName(fileName) < currentGen) {
        let sis: SegmentInfos | null = null;
        try {
          // IOException allowed to throw there, in case segments_N is corrupt
          sis = SegmentInfos.readCommit(dir, fileName);
        } catch (e) {
          if (!(e instanceof FileNotFoundException || e instanceof NoSuchFileException)) throw e;
          // LUCENE-948: on NFS (and maybe others), if you have writers switching back and forth between machines, it's very likely that the dir listing will be stale and will claim a file segments_X exists when in fact it doesn't. So we catch this and handle it as if the file does not exist
        }

        if (sis !== null) commits.push(factory().readerCommit(sis, dir));
      }
    }

    commits.sort((a, b) => a.compareTo(b));
    return commits;
  }

  /** Returns <code>true</code> if an index likely exists at the specified directory. Note that if a corrupt index exists, or if an index in the process of committing the return value is not deterministic. */
  static indexExists(directory: Directory): boolean {
    // LUCENE-2812, LUCENE-2727, LUCENE-4738: this logic will return true in cases that should arguably be false, such as only IW.prepareCommit has been called, or a corrupt first commit, but it's too deadly to make this logic "smarter" and risk accidentally returning false due to various cases like file race conditions.
    const files = directory.listAll();
    const prefix = IndexFileNames.SEGMENTS + "_";
    for (const file of files) {
      if (file.startsWith(prefix)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Expert: Constructs a {@code DirectoryReader} on the given subReaders.
   * @param segmentReaders the wrapped atomic index segment readers. This array is returned by {@link getSequentialSubReaders} and used to resolve the correct subreader for docID-based methods. <b>Please note:</b> This array is <b>not</b> cloned and not protected for modification outside of this reader. Subclasses of {@code DirectoryReader} should take care to not allow modification of this internal array, e.g. {@link doOpenIfChanged}.
   */
  protected constructor(directory: Directory, segmentReaders: LeafReader[]) {
    super(segmentReaders);
    this.directory_ = directory;
  }

  protected override isDirectoryReader(): boolean {
    return true;
  }

  /** Returns the directory this index resides in. */
  directory(): Directory {
    return this.directory_;
  }

  /** Implement this method to support {@link openIfChanged}. If this reader does not support reopen, return {@code null}, so client code is happy. This should be consistent with {@link isCurrent} (should always return {@code true}) if reopen is not supported. */
  protected abstract doOpenIfChanged(): DirectoryReader | null;

  /** Implement this method to support {@link openIfChanged(DirectoryReader, IndexCommit)}. */
  protected abstract doOpenIfChangedCommit(commit: IndexCommit): DirectoryReader | null;

  /** Version number when this IndexReader was opened. */
  abstract getVersion(): number;

  /** Check whether any new changes have occurred to the index since this reader was opened. */
  abstract isCurrent(): boolean;

  /** Expert: return the IndexCommit that this reader has opened. @lucene.experimental */
  abstract getIndexCommit(): IndexCommit;
}
