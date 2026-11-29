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

// Port of org.apache.lucene.codecs.lucene50.Lucene50CompoundReader (Lucene 5.2.1).
//
// Deviations: file offsets/lengths are numbers; listAll() returns the entries in insertion (file) order instead of
// Java's HashMap order; try-with-resources on the entries stream is a try/finally.

import { CodecUtil } from "../CodecUtil.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import type { SegmentInfo } from "../../index/SegmentInfo.js";
import { FileNotFoundException, UnsupportedOperationException } from "../../errors.js";
import { Directory } from "../../store/Directory.js";
import { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { IndexOutput } from "../../store/IndexOutput.js";
import type { Lock } from "../../store/Lock.js";
import { IOUtils } from "../../util/IOUtils.js";
import { Lucene50CompoundFormat } from "./Lucene50CompoundFormat.js";

/**
 * Class for accessing a compound stream. This class implements a directory, but is limited to only read operations.
 * Directory methods that would normally modify data throw an exception.
 * @lucene.experimental
 */
export class Lucene50CompoundReader extends Directory {
  private readonly directory: Directory;
  private readonly segmentName: string;
  private readonly entries: ReadonlyMap<string, FileEntry>;
  private readonly handle: IndexInput;
  private version = 0;

  /** Offset/Length for a slice inside of a compound file */
  static readonly FileEntry = class FileEntry {
    offset = 0;
    length = 0;
  };

  /** Create a new CompoundFileDirectory. */
  constructor(directory: Directory, si: SegmentInfo, context: IOContext) {
    super();
    this.directory = directory;
    this.segmentName = si.name;
    const dataFileName = IndexFileNames.segmentFileName(this.segmentName, "", Lucene50CompoundFormat.DATA_EXTENSION)!;
    const entriesFileName = IndexFileNames.segmentFileName(this.segmentName, "", Lucene50CompoundFormat.ENTRIES_EXTENSION)!;
    this.entries = this.readEntries(si.getId()!, directory, entriesFileName);
    let success = false;
    this.handle = directory.openInput(dataFileName, context);
    try {
      CodecUtil.checkIndexHeader(this.handle, Lucene50CompoundFormat.DATA_CODEC, this.version, this.version, si.getId()!, "");

      // NOTE: data file is too costly to verify checksum against all the bytes on open, but for now we at least
      // verify proper structure of the checksum footer: which looks for FOOTER_MAGIC + algorithmID. This is cheap
      // and can detect some forms of corruption such as file truncation.
      CodecUtil.retrieveChecksum(this.handle);
      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(this.handle);
      }
    }
  }

  /** Helper method that reads CFS entries from an input stream */
  private readEntries(segmentID: Uint8Array, dir: Directory, entriesFileName: string): ReadonlyMap<string, FileEntry> {
    let mapping: Map<string, FileEntry> | null = null;
    const entriesStream = dir.openChecksumInput(entriesFileName, IOContext.READONCE);
    try {
      let priorE: unknown = null;
      try {
        this.version = CodecUtil.checkIndexHeader(
          entriesStream,
          Lucene50CompoundFormat.ENTRY_CODEC,
          Lucene50CompoundFormat.VERSION_START,
          Lucene50CompoundFormat.VERSION_CURRENT,
          segmentID,
          "",
        );
        const numEntries = entriesStream.readVInt();
        mapping = new Map();
        for (let i = 0; i < numEntries; i++) {
          const fileEntry = new Lucene50CompoundReader.FileEntry();
          const id = entriesStream.readString();
          const previous = mapping.get(id);
          mapping.set(id, fileEntry);
          if (previous !== undefined) {
            throw new CorruptIndexException("Duplicate cfs entry id=" + id + " in CFS ", entriesStream);
          }
          fileEntry.offset = Number(entriesStream.readLong());
          fileEntry.length = Number(entriesStream.readLong());
        }
      } catch (exception) {
        priorE = exception;
      } finally {
        CodecUtil.checkFooter(entriesStream, priorE);
      }
    } finally {
      entriesStream.close();
    }
    return mapping!;
  }

  close(): void {
    IOUtils.close(this.handle);
  }

  openInput(name: string, _context: IOContext): IndexInput {
    this.ensureOpen();
    const id = IndexFileNames.stripSegmentName(name);
    const entry = this.entries.get(id);
    if (entry === undefined) {
      throw new FileNotFoundException(
        "No sub-file with id " + id + " found (fileName=" + name + " files: [" + Array.from(this.entries.keys()).join(", ") + "])",
      );
    }
    return this.handle.slice(name, entry.offset, entry.length);
  }

  /** Returns an array of strings, one for each file in the directory. */
  listAll(): string[] {
    this.ensureOpen();
    const res = Array.from(this.entries.keys());
    // Add the segment name
    for (let i = 0; i < res.length; i++) {
      res[i] = this.segmentName + res[i];
    }
    return res;
  }

  /** Not implemented @throws UnsupportedOperationException always: not supported by CFS */
  deleteFile(_name: string): void {
    throw new UnsupportedOperationException();
  }

  /** Not implemented @throws UnsupportedOperationException always: not supported by CFS */
  renameFile(_from: string, _to: string): void {
    throw new UnsupportedOperationException();
  }

  /** Returns the length of a file in the directory. */
  fileLength(name: string): number {
    this.ensureOpen();
    const e = this.entries.get(IndexFileNames.stripSegmentName(name));
    if (e === undefined) throw new FileNotFoundException(name);
    return e.length;
  }

  createOutput(_name: string, _context: IOContext): IndexOutput {
    throw new UnsupportedOperationException();
  }

  sync(_names: Iterable<string>): void {
    throw new UnsupportedOperationException();
  }

  makeLock(_name: string): Lock {
    throw new UnsupportedOperationException();
  }

  override toString(): string {
    return 'CompoundFileDirectory(segment="' + this.segmentName + '" in dir=' + this.directory + ")";
  }
}

type FileEntry = InstanceType<typeof Lucene50CompoundReader.FileEntry>;
