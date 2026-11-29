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

// Port of org.apache.lucene.index.SegmentInfos (Lucene 5.2.1) -- reads every segments_N format from 4.0 to 5.2.
//
// Deviations:
//  - Numbers: generation, lastGeneration and version are numbers (Java long); the gens inside the file are read as
//    bigint and converted.
//  - Not ported yet (they need IndexWriter/MergePolicy, i.e. the write path): applyMergeChanges. The commit
//    protocol (write/prepareCommit/finishCommit/rollbackCommit) is ported.
//  - IndexWriter.getActualMaxDocs() is the constant IndexWriter.MAX_DOCS (Integer.MAX_VALUE - 128) until
//    IndexWriter exists.
//  - FindSegmentsFile.run(commit) takes a structural IndexCommit (getDirectory/getSegmentsFileName).
//  - Java's try-with-resources on the input is a try/finally; infoStream is any object with println(string).
//  - Codec lookup goes through the explicit registry; importing this module registers the default codecs.

import "../codecs/DefaultCodecs.js";
import { Codec } from "../codecs/Codec.js";
import { CodecUtil } from "../codecs/CodecUtil.js";
import { IOException, IllegalArgumentException, IllegalStateException, NullPointerException } from "../errors.js";
import type { ChecksumIndexInput } from "../store/ChecksumIndexInput.js";
import type { DataInput } from "../store/DataInput.js";
import type { Directory } from "../store/Directory.js";
import { IOContext } from "../store/IOContext.js";
import type { IndexOutput } from "../store/IndexOutput.js";
import { lassert } from "../util/assertions.js";
import { IOUtils } from "../util/IOUtils.js";
import { Long } from "../util/JavaNumbers.js";
import { StringHelper } from "../util/StringHelper.js";
import { CorruptIndexException } from "./CorruptIndexException.js";
import { IndexFileNames } from "./IndexFileNames.js";
import { IndexFormatTooOldException } from "./IndexFormatTooOldException.js";
import { IndexNotFoundException } from "./IndexNotFoundException.js";
import { SegmentCommitInfo } from "./SegmentCommitInfo.js";

/** IndexWriter.MAX_DOCS: Integer.MAX_VALUE - 128 (IndexWriter.getActualMaxDocs() without test overrides). */
const ACTUAL_MAX_DOCS = 2147483647 - 128;

/** Prints the given message to the infoStream. */
function sisMessage(message: string): void {
  SegmentInfos.getInfoStream()!.println("SIS [main]: " + message);
}

/** The minimal part of IndexCommit used by {@link FindSegmentsFile}. */
export interface SegmentsCommit {
  getDirectory(): Directory;
  getSegmentsFileName(): string;
}

/** Where infoStream messages go (java.io.PrintStream). */
export interface InfoStream {
  println(message: string): void;
}

/**
 * Utility class for executing code that needs to do something with the current segments file. This is necessary with
 * lock-less commits because from the time you locate the current segments file name, until you actually open it, read
 * its contents, or check modified time, etc., it could have been deleted due to a writer commit finishing.
 */
export abstract class FindSegmentsFile<T> {
  /** @internal */
  readonly directory: Directory;

  /** Sole constructor. */
  constructor(directory: Directory) {
    this.directory = directory;
  }

  /** Locate the most recent segments file and run {@link doBody} on it. */
  run(commit: SegmentsCommit | null = null): T {
    if (commit !== null) {
      if (this.directory !== commit.getDirectory()) throw new IOException("the specified commit does not match the specified Directory");
      return this.doBody(commit.getSegmentsFileName());
    }

    let lastGen = -1;
    let gen = -1;
    let exc: unknown = null;

    // Loop until we succeed in calling doBody() without hitting an IOException. An IOException most likely means a
    // commit was in process and has finished, in the time it took us to load the now-old infos files (and segments
    // files). It's also possible it's a true error (corrupt index). To distinguish these, on each retry we must see
    // "forward progress" on which generation we are trying to load.
    for (;;) {
      lastGen = gen;
      const files = this.directory.listAll();
      const files2 = this.directory.listAll();
      files.sort();
      files2.sort();
      if (files.length !== files2.length || files.some((f, i) => f !== files2[i])) {
        // listAll() is weakly consistent, this means we hit "concurrent modification exception"
        continue;
      }
      gen = SegmentInfos.getLastCommitGeneration(files);

      if (SegmentInfos.getInfoStream() !== null) {
        sisMessage("directory listing gen=" + gen);
      }

      if (gen === -1) {
        throw new IndexNotFoundException("no segments* file found in " + this.directory + ": files: [" + files.join(", ") + "]");
      } else if (gen > lastGen) {
        const segmentFileName = IndexFileNames.fileNameFromGeneration(IndexFileNames.SEGMENTS, "", gen)!;

        try {
          const t = this.doBody(segmentFileName);
          if (SegmentInfos.getInfoStream() !== null) {
            sisMessage("success on " + segmentFileName);
          }
          return t;
        } catch (err) {
          if (!(err instanceof IOException)) throw err;
          // Save the original root cause:
          if (exc === null) {
            exc = err;
          }
          if (SegmentInfos.getInfoStream() !== null) {
            sisMessage("primary Exception on '" + segmentFileName + "': " + err + "'; will retry: gen = " + gen);
          }
        }
      } else {
        // gen did not increase: nothing more to try
        if (exc === null) throw new NullPointerException();
        throw exc;
      }
    }
  }

  /** Subclass must implement this. The assumption is an IOException will be thrown if something goes wrong during the processing that could have been caused by a writer committing. */
  protected abstract doBody(segmentFileName: string): T;
}

/**
 * A collection of segmentInfo objects with methods for operating on those segments in relation to the file system.
 * <p>The active segments in the index are stored in the segment info file, <tt>segments_N</tt>.</p>
 */
export class SegmentInfos implements Iterable<SegmentCommitInfo> {
  /** The file format version for the segments_N codec header, up to 4.5. */
  static readonly VERSION_40 = 0;

  /** The file format version for the segments_N codec header, since 4.6+. */
  static readonly VERSION_46 = 1;

  /** The file format version for the segments_N codec header, since 4.8+ */
  static readonly VERSION_48 = 2;

  /** The file format version for the segments_N codec header, since 4.9+ */
  static readonly VERSION_49 = 3;

  /** The file format version for the segments_N codec header, since 5.0+ */
  static readonly VERSION_50 = 4;

  /** The file format version for the segments_N codec header, since 5.1+ */
  static readonly VERSION_51 = 5; // use safe maps
  /** @internal */
  static readonly VERSION_CURRENT = SegmentInfos.VERSION_51;

  /** Used to name new segments. */
  counter = 0;

  /** Counts how often the index has been changed. */
  version = 0;

  private generation = 0; // generation of the "segments_N" for the next commit
  private lastGeneration = 0; // generation of the "segments_N" file we last successfully read
  // or wrote; this is normally the same as generation except if
  // there was an IOException that had interrupted a commit

  /** Opaque Map&lt;String, String&gt; that user can specify during IndexWriter.commit */
  userData: ReadonlyMap<string, string> = new Map();

  private segments: SegmentCommitInfo[] = [];

  private static infoStream: InfoStream | null = null;

  private id: Uint8Array | null = null;

  /** Sole constructor. Typically you call this and then use {@link readLatestCommit} to populate. */
  constructor() {}

  /** Returns {@link SegmentCommitInfo} at the provided index. */
  info(i: number): SegmentCommitInfo {
    if (i < 0 || i >= this.segments.length) {
      throw new RangeError("Index " + i + " out of bounds for length " + this.segments.length);
    }
    return this.segments[i];
  }

  /**
   * Get the generation of the most recent commit to the list of index files (N in the segments_N file).
   * @param files -- array of file names to check
   */
  static getLastCommitGeneration(files: string[]): number;
  /** Get the generation of the most recent commit to the index in this directory (N in the segments_N file). */
  static getLastCommitGeneration(directory: Directory): number;
  static getLastCommitGeneration(arg: string[] | Directory): number {
    const files = Array.isArray(arg) ? arg : arg.listAll();
    let max = -1;
    for (const file of files) {
      if (file.startsWith(IndexFileNames.SEGMENTS) && file !== IndexFileNames.OLD_SEGMENTS_GEN) {
        const gen = SegmentInfos.generationFromSegmentsFileName(file);
        if (gen > max) {
          max = gen;
        }
      }
    }
    return max;
  }

  /** Get the filename of the segments_N file for the most recent commit in the list of index files. */
  static getLastCommitSegmentsFileName(files: string[]): string | null;
  /** Get the filename of the segments_N file for the most recent commit to the index in this Directory. */
  static getLastCommitSegmentsFileName(directory: Directory): string | null;
  static getLastCommitSegmentsFileName(arg: string[] | Directory): string | null {
    return IndexFileNames.fileNameFromGeneration(
      IndexFileNames.SEGMENTS,
      "",
      Array.isArray(arg) ? SegmentInfos.getLastCommitGeneration(arg) : SegmentInfos.getLastCommitGeneration(arg),
    );
  }

  /** Get the segments_N filename in use by this segment infos. */
  getSegmentsFileName(): string | null {
    return IndexFileNames.fileNameFromGeneration(IndexFileNames.SEGMENTS, "", this.lastGeneration);
  }

  /** Parse the generation off the segments file name and return it. */
  static generationFromSegmentsFileName(fileName: string): number {
    if (fileName === IndexFileNames.SEGMENTS) {
      return 0;
    } else if (fileName.startsWith(IndexFileNames.SEGMENTS)) {
      return Number(Long.parseLong(fileName.substring(1 + IndexFileNames.SEGMENTS.length), 36));
    } else {
      throw new IllegalArgumentException('fileName "' + fileName + '" is not a segments file');
    }
  }

  /** return generation of the next pending_segments_N that will be written */
  private getNextPendingGeneration(): number {
    if (this.generation === -1) {
      return 1;
    } else {
      return this.generation + 1;
    }
  }

  /** Since Lucene 5.0, every commit (segments_N) writes a unique id. This will return that id, or null if this was an older version. */
  getId(): Uint8Array | null {
    return this.id === null ? null : this.id.slice();
  }

  /** Read a particular segmentFileName. Note that this may throw an IOException if a commit is in process. */
  static readCommit(directory: Directory, segmentFileName: string): SegmentInfos {
    const generation = SegmentInfos.generationFromSegmentsFileName(segmentFileName);
    const input: ChecksumIndexInput = directory.openChecksumInput(segmentFileName, IOContext.READ);
    try {
      // NOTE: as long as we want to throw indexformattooold (vs corruptindexexception), we need
      // to read the magic ourselves.
      const magic = input.readInt();
      if (magic !== CodecUtil.CODEC_MAGIC) {
        throw new IndexFormatTooOldException(input, magic, CodecUtil.CODEC_MAGIC, CodecUtil.CODEC_MAGIC);
      }
      const format = CodecUtil.checkHeaderNoMagic(input, "segments", SegmentInfos.VERSION_40, SegmentInfos.VERSION_CURRENT);
      let id: Uint8Array | null = null;
      if (format >= SegmentInfos.VERSION_50) {
        id = new Uint8Array(StringHelper.ID_LENGTH);
        input.readBytes(id, 0, id.length);
        CodecUtil.checkIndexHeaderSuffix(input, generation.toString(36));
      }

      const infos = new SegmentInfos();
      infos.id = id;
      infos.generation = generation;
      infos.lastGeneration = generation;
      infos.version = Number(input.readLong());
      infos.counter = input.readInt();
      const numSegments = input.readInt();
      if (numSegments < 0) {
        throw new CorruptIndexException("invalid segment count: " + numSegments, input);
      }
      let totalDocs = 0;
      for (let seg = 0; seg < numSegments; seg++) {
        const segName = input.readString();
        let segmentID: Uint8Array | null;
        if (format >= SegmentInfos.VERSION_50) {
          const hasID = input.readByte();
          if (hasID === 1) {
            segmentID = new Uint8Array(StringHelper.ID_LENGTH);
            input.readBytes(segmentID, 0, segmentID.length);
          } else if (hasID === 0) {
            segmentID = null; // 4.x segment, doesn't have an ID
          } else {
            throw new CorruptIndexException("invalid hasID byte, got: " + ((hasID << 24) >> 24), input);
          }
        } else {
          segmentID = null;
        }
        const codec = SegmentInfos.readCodec(input);
        const info = codec.segmentInfoFormat().read(directory, segName, segmentID!, IOContext.READ);
        info.setCodec(codec);
        totalDocs += info.maxDoc();
        const delGen = Number(input.readLong());
        const delCount = input.readInt();
        if (delCount < 0 || delCount > info.maxDoc()) {
          throw new CorruptIndexException("invalid deletion count: " + delCount + " vs maxDoc=" + info.maxDoc(), input);
        }
        let fieldInfosGen = -1;
        if (format >= SegmentInfos.VERSION_46) {
          fieldInfosGen = Number(input.readLong());
        }
        let dvGen: number;
        if (format >= SegmentInfos.VERSION_49) {
          dvGen = Number(input.readLong());
        } else {
          dvGen = fieldInfosGen;
        }
        const siPerCommit = new SegmentCommitInfo(info, delCount, delGen, fieldInfosGen, dvGen);
        if (format >= SegmentInfos.VERSION_46) {
          if (format < SegmentInfos.VERSION_49) {
            // Recorded per-generation files, which with 4.9 changed to per-field files
            const numGensUpdatesFiles = input.readInt();
            const genUpdatesFiles = new Map<number, ReadonlySet<string>>();
            for (let i = 0; i < numGensUpdatesFiles; i++) {
              const gen = Number(input.readLong());
              genUpdatesFiles.set(gen, input.readStringSet());
            }
            siPerCommit.setGenUpdatesFiles(genUpdatesFiles);
          } else {
            if (format >= SegmentInfos.VERSION_51) {
              siPerCommit.setFieldInfosFiles(input.readSetOfStrings());
            } else {
              siPerCommit.setFieldInfosFiles(input.readStringSet());
            }
            const dvUpdateFiles = new Map<number, ReadonlySet<string>>();
            const numDVFields = input.readInt();
            for (let i = 0; i < numDVFields; i++) {
              const field = input.readInt();
              if (format >= SegmentInfos.VERSION_51) {
                dvUpdateFiles.set(field, input.readSetOfStrings());
              } else {
                dvUpdateFiles.set(field, input.readStringSet());
              }
            }
            siPerCommit.setDocValuesUpdatesFiles(dvUpdateFiles);
          }
        }
        infos.add(siPerCommit);
      }

      if (format >= SegmentInfos.VERSION_51) {
        infos.userData = input.readMapOfStrings();
      } else {
        infos.userData = input.readStringStringMap();
      }

      if (format >= SegmentInfos.VERSION_48) {
        CodecUtil.checkFooter(input);
      } else {
        const checksumNow = input.getChecksum();
        const checksumThen = input.readLong();
        if (checksumNow !== checksumThen) {
          throw new CorruptIndexException(
            "checksum failed (hardware problem?) : expected=" + BigInt.asUintN(64, checksumThen).toString(16) +
              " actual=" + BigInt.asUintN(64, checksumNow).toString(16),
            input,
          );
        }
        CodecUtil.checkEOF(input);
      }

      // LUCENE-6299: check we are in bounds
      if (totalDocs > ACTUAL_MAX_DOCS) {
        throw new CorruptIndexException(
          "Too many documents: an index cannot exceed " + ACTUAL_MAX_DOCS + " but readers have total maxDoc=" + totalDocs,
          input,
        );
      }

      return infos;
    } finally {
      input.close();
    }
  }

  private static readonly unsupportedCodecs: readonly string[] = ["Lucene3x"];

  private static readCodec(input: DataInput): Codec {
    const name = input.readString();
    try {
      return Codec.forName(name);
    } catch (e) {
      if (e instanceof IllegalArgumentException) {
        if (SegmentInfos.unsupportedCodecs.includes(name)) {
          // We do not support those codecs anymore
          const newExc = new IndexFormatTooOldException(input, "Codec '" + name + "' is too old");
          (newExc as { cause?: unknown }).cause = e;
          throw newExc;
        }
        if (name.startsWith("Lucene")) {
          const iae = new IllegalArgumentException(
            "Could not load codec '" + name + "'.  Did you forget to add lucene-backward-codecs.jar?",
          );
          (iae as { cause?: unknown }).cause = e;
          throw iae;
        }
      }
      throw e;
    }
  }

  /** Find the latest commit ({@link FindSegmentsFile}), as a {@link SegmentInfos}. */
  static readLatestCommit(directory: Directory): SegmentInfos {
    return new (class extends FindSegmentsFile<SegmentInfos> {
      protected override doBody(segmentFileName: string): SegmentInfos {
        return SegmentInfos.readCommit(directory, segmentFileName);
      }
    })(directory).run();
  }

  // Only true after prepareCommit has been called and before finishCommit is called
  /** @internal */
  pendingCommit = false;

  private write(directory: Directory): void {
    const nextGeneration = this.getNextPendingGeneration();
    const segmentFileName = IndexFileNames.fileNameFromGeneration(IndexFileNames.PENDING_SEGMENTS, "", nextGeneration)!;

    // Always advance the generation on write:
    this.generation = nextGeneration;

    let segnOutput: IndexOutput | null = null;
    let success = false;

    try {
      segnOutput = directory.createOutput(segmentFileName, IOContext.DEFAULT);
      CodecUtil.writeIndexHeader(segnOutput, "segments", SegmentInfos.VERSION_CURRENT, StringHelper.randomId(), nextGeneration.toString(36));
      segnOutput.writeLong(BigInt(this.version));
      segnOutput.writeInt(this.counter); // write counter
      segnOutput.writeInt(this.size()); // write infos
      for (const siPerCommit of this) {
        const si = siPerCommit.info;
        segnOutput.writeString(si.name);
        const segmentID = si.getId();
        // TODO: remove this in lucene 6, we don't need to include 4.x segments in commits anymore
        if (segmentID === null) {
          segnOutput.writeByte(0);
        } else {
          if (segmentID.length !== StringHelper.ID_LENGTH) {
            throw new IllegalStateException("cannot write segment: invalid id segment=" + si.name + "id=" + StringHelper.idToString(segmentID));
          }
          segnOutput.writeByte(1);
          segnOutput.writeBytes(segmentID, 0, segmentID.length);
        }
        segnOutput.writeString(si.getCodec()!.getName());
        segnOutput.writeLong(BigInt(siPerCommit.getDelGen()));
        const delCount = siPerCommit.getDelCount();
        if (delCount < 0 || delCount > si.maxDoc()) {
          throw new IllegalStateException("cannot write segment: invalid maxDoc segment=" + si.name + " maxDoc=" + si.maxDoc() + " delCount=" + delCount);
        }
        segnOutput.writeInt(delCount);
        segnOutput.writeLong(BigInt(siPerCommit.getFieldInfosGen()));
        segnOutput.writeLong(BigInt(siPerCommit.getDocValuesGen()));
        segnOutput.writeSetOfStrings(siPerCommit.getFieldInfosFiles());
        const dvUpdatesFiles = siPerCommit.getDocValuesUpdatesFiles();
        segnOutput.writeInt(dvUpdatesFiles.size);
        for (const [k, v] of dvUpdatesFiles) {
          segnOutput.writeInt(k);
          segnOutput.writeSetOfStrings(v);
        }
        lassert(() => si.dir === directory);
      }
      segnOutput.writeMapOfStrings(this.userData);
      CodecUtil.writeFooter(segnOutput);
      segnOutput.close();
      directory.sync([segmentFileName]);
      success = true;
    } finally {
      if (success) {
        this.pendingCommit = true;
      } else {
        // We hit an exception above; try to close the file but suppress any exception:
        IOUtils.closeWhileHandlingException(segnOutput);
        // Try not to leave a truncated segments_N file in the index:
        IOUtils.deleteFilesIgnoringExceptions(directory, segmentFileName);
      }
    }
  }

  /** Returns a copy of this instance, also copying each SegmentInfo. */
  clone(): SegmentInfos {
    const sis = new SegmentInfos();
    sis.counter = this.counter;
    sis.version = this.version;
    sis.generation = this.generation;
    sis.lastGeneration = this.lastGeneration;
    sis.id = this.id;
    sis.pendingCommit = this.pendingCommit;
    for (const info of this) {
      lassert(() => info.info.getCodec() !== null);
      // dont directly access segments, use add method!!!
      sis.add(info.clone());
    }
    sis.userData = new Map(this.userData);
    return sis;
  }

  /** version number when this SegmentInfos was generated. */
  getVersion(): number {
    return this.version;
  }

  /** Returns current generation. */
  getGeneration(): number {
    return this.generation;
  }

  /** Returns last succesfully read or written generation. */
  getLastGeneration(): number {
    return this.lastGeneration;
  }

  /** If non-null, information about retries when loading the segments file will be printed to this. */
  static setInfoStream(infoStream: InfoStream | null): void {
    SegmentInfos.infoStream = infoStream;
  }

  /** Returns infoStream. */
  static getInfoStream(): InfoStream | null {
    return SegmentInfos.infoStream;
  }

  /** @internal */
  updateGeneration(other: SegmentInfos): void {
    this.lastGeneration = other.lastGeneration;
    this.generation = other.generation;
  }

  /** @internal */
  setGeneration(generation: number): void {
    this.generation = generation;
    this.lastGeneration = generation;
  }

  /** @internal Call this to start a commit. This writes the new segments file, but writes an invalid checksum at the end, so that it is not visible to readers. */
  rollbackCommit(dir: Directory): void {
    if (this.pendingCommit) {
      this.pendingCommit = false;

      // we try to clean up our pending_segments_N

      // Must carefully compute fileName from "generation" since lastGeneration isn't incremented:
      const pending = IndexFileNames.fileNameFromGeneration(IndexFileNames.PENDING_SEGMENTS, "", this.generation);
      // Suppress so we keep throwing the original exception in our caller
      IOUtils.deleteFilesIgnoringExceptions(dir, pending!);
    }
  }

  /** @internal Call this to start a commit. */
  prepareCommit(dir: Directory): void {
    if (this.pendingCommit) {
      throw new IllegalStateException("prepareCommit was already called");
    }
    this.write(dir);
  }

  /** Returns all file names referenced by SegmentInfo. The returned collection is recomputed on each invocation. */
  files(includeSegmentsFile: boolean): Set<string>;
  /** @deprecated Java's files(Directory, boolean); the directory is ignored. */
  files(dir: Directory, includeSegmentsFile: boolean): Set<string>;
  files(a: Directory | boolean, b?: boolean): Set<string> {
    const includeSegmentsFile = typeof a === "boolean" ? a : b!;
    const files = new Set<string>();
    if (includeSegmentsFile) {
      const segmentFileName = this.getSegmentsFileName();
      if (segmentFileName !== null) {
        /*
         * TODO: if lastGen == -1 we get might get null here it seems wrong to add null to the files set
         */
        files.add(segmentFileName);
      }
    }
    const size = this.size();
    for (let i = 0; i < size; i++) {
      const info = this.info(i);
      for (const f of info.files()) files.add(f);
    }
    return files;
  }

  /** @internal Returns the name of the committed file. */
  finishCommit(dir: Directory): string {
    if (this.pendingCommit === false) {
      throw new IllegalStateException("prepareCommit was not called");
    }
    let success = false;
    let dest: string;
    try {
      const src = IndexFileNames.fileNameFromGeneration(IndexFileNames.PENDING_SEGMENTS, "", this.generation)!;
      dest = IndexFileNames.fileNameFromGeneration(IndexFileNames.SEGMENTS, "", this.generation)!;
      dir.renameFile(src, dest);
      success = true;
    } finally {
      if (!success) {
        this.rollbackCommit(dir);
      }
    }

    this.pendingCommit = false;
    this.lastGeneration = this.generation;
    return dest;
  }

  /** @internal Writes and syncs to the Directory dir, taking care to remove the segments file on exception. */
  commit(dir: Directory): void {
    this.prepareCommit(dir);
    this.finishCommit(dir);
  }

  /** Returns readable description of this segment. */
  toString(): string {
    let buffer = (this.getSegmentsFileName() as string) + ": ";
    const count = this.size();
    for (let i = 0; i < count; i++) {
      if (i > 0) {
        buffer += " ";
      }
      const info = this.info(i);
      buffer += info.toString(0);
    }
    return buffer;
  }

  /** Return {@code userData} saved with this commit. */
  getUserData(): ReadonlyMap<string, string> {
    return this.userData;
  }

  /** @internal */
  setUserData(data: ReadonlyMap<string, string> | null): void {
    if (data === null) {
      this.userData = new Map();
    } else {
      this.userData = data;
    }
    this.changed();
  }

  /** @internal Replaces all segments in this instance, but keeps generation, version, counter so that future commits remain write once. */
  replace(other: SegmentInfos): void {
    this.rollbackSegmentInfos(other.asList());
    this.lastGeneration = other.lastGeneration;
  }

  /** Returns sum of all segment's maxDocs. Note that this does not include deletions */
  totalMaxDoc(): number {
    let count = 0;
    for (const info of this) {
      count += info.info.maxDoc();
    }
    // we should never hit this, checks should happen elsewhere...
    lassert(() => count <= ACTUAL_MAX_DOCS);
    return count;
  }

  /** Call this before committing if changes have been made to the segments. */
  changed(): void {
    this.version++;
  }

  /** @internal applyMergeChanges needs MergePolicy.OneMerge (write path): not ported yet. */

  /** @internal */
  createBackupSegmentInfos(): SegmentCommitInfo[] {
    const list: SegmentCommitInfo[] = [];
    for (const info of this) {
      lassert(() => info.info.getCodec() !== null);
      list.push(info.clone());
    }
    return list;
  }

  /** @internal */
  rollbackSegmentInfos(infos: Iterable<SegmentCommitInfo>): void {
    const copy = Array.from(infos);
    this.clear();
    this.addAll(copy);
  }

  /** Returns an <b>unmodifiable</b> {@link Iterator} of contained segments in order. */
  [Symbol.iterator](): Iterator<SegmentCommitInfo> {
    return this.segments[Symbol.iterator]();
  }

  /** Returns all contained segments as an <b>unmodifiable</b> {@link List} view. */
  asList(): readonly SegmentCommitInfo[] {
    return this.segments;
  }

  /** Returns number of {@link SegmentCommitInfo}s. */
  size(): number {
    return this.segments.length;
  }

  /** Appends the provided {@link SegmentCommitInfo}. */
  add(si: SegmentCommitInfo): void {
    this.segments.push(si);
  }

  /** Appends the provided {@link SegmentCommitInfo}s. */
  addAll(sis: Iterable<SegmentCommitInfo>): void {
    for (const si of sis) {
      this.add(si);
    }
  }

  /** Clear all {@link SegmentCommitInfo}s. */
  clear(): void {
    this.segments = [];
  }

  /** Remove the provided {@link SegmentCommitInfo}. <p><b>WARNING</b>: O(N) cost</p> */
  remove(si: SegmentCommitInfo): void;
  /** @internal Remove the {@link SegmentCommitInfo} at the given index. <p><b>WARNING</b>: O(N) cost</p> */
  remove(index: number): void;
  remove(arg: SegmentCommitInfo | number): void {
    if (typeof arg === "number") {
      this.segments.splice(arg, 1);
    } else {
      const i = this.segments.indexOf(arg);
      if (i >= 0) this.segments.splice(i, 1);
    }
  }

  /** @internal Return true if the provided {@link SegmentCommitInfo} is contained. <p><b>WARNING</b>: O(N) cost</p> */
  contains(si: SegmentCommitInfo): boolean {
    return this.segments.includes(si);
  }

  /** @internal Returns index of the provided {@link SegmentCommitInfo}. <p><b>WARNING</b>: O(N) cost</p> */
  indexOf(si: SegmentCommitInfo): number {
    return this.segments.indexOf(si);
  }
}
