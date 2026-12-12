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
// Port of org.apache.lucene.codecs.lucene40.Lucene40CompoundReader (Lucene 5.2.1, backward-codecs). Read only: the
// write-mode (Lucene40CompoundWriter) is not ported.
//
// Deviations: file offsets/lengths are numbers; listAll() returns the entries in file order instead of Java's HashMap
// order; the constructor has no openForWrite argument.

import { CodecUtil } from "../CodecUtil.js";
import { CorruptIndexException } from "../../index/CorruptIndexException.js";
import { IndexFileNames } from "../../index/IndexFileNames.js";
import { FileNotFoundException, UnsupportedOperationException } from "../../errors.js";
import { Directory } from "../../store/Directory.js";
import { IOContext } from "../../store/IOContext.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { IndexOutput } from "../../store/IndexOutput.js";
import type { Lock } from "../../store/Lock.js";
import { IOUtils } from "../../util/IOUtils.js";

/** Offset/Length for a slice inside of a compound file */
class FileEntry {
  offset = 0;
  length = 0;
}

/**
 * Lucene 4.x compound file format
 * @deprecated only for reading 4.x segments
 */
export class Lucene40CompoundReader extends Directory {
  static readonly DATA_CODEC = "CompoundFileWriterData";
  static readonly VERSION_START = 0;
  static readonly VERSION_CHECKSUM = 1;
  static readonly VERSION_CURRENT = Lucene40CompoundReader.VERSION_CHECKSUM;
  static readonly ENTRY_CODEC = "CompoundFileWriterEntries";
  /** Extension of compound file */
  static readonly COMPOUND_FILE_EXTENSION = "cfs";
  /** Extension of compound file entries */
  static readonly COMPOUND_FILE_ENTRIES_EXTENSION = "cfe";

  private readonly directory: Directory;
  private readonly fileName: string;
  private readonly entries: ReadonlyMap<string, FileEntry>;
  private readonly handle: IndexInput;
  private version = 0;
  private isOpen: boolean;

  /** Create a new CompoundFileDirectory. */
  constructor(directory: Directory, fileName: string, context: IOContext) {
    super();
    this.directory = directory;
    this.fileName = fileName;
    this.isOpen = false;
    let success = false;
    this.handle = directory.openInput(fileName, context);
    let entries: ReadonlyMap<string, FileEntry>;
    try {
      entries = this.readEntries(directory, fileName);
      if (this.version >= Lucene40CompoundReader.VERSION_CHECKSUM) {
        CodecUtil.checkHeader(this.handle, Lucene40CompoundReader.DATA_CODEC, this.version, this.version);
        // NOTE: data file is too costly to verify checksum against all the bytes on open,
        // but for now we at least verify proper structure of the checksum footer: which looks
        // for FOOTER_MAGIC + algorithmID. This is cheap and can detect some forms of corruption
        // such as file truncation.
        CodecUtil.retrieveChecksum(this.handle);
      }
      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException(this.handle);
      }
    }
    this.entries = entries;
    this.isOpen = true;
  }

  /** Helper method that reads CFS entries from an input stream */
  private readEntries(dir: Directory, name: string): ReadonlyMap<string, FileEntry> {
    let entriesStream = null;
    let mapping: Map<string, FileEntry> | null = null;
    let success = false;
    try {
      const entriesFileName = IndexFileNames.segmentFileName(IndexFileNames.stripExtension(name), "", Lucene40CompoundReader.COMPOUND_FILE_ENTRIES_EXTENSION)!;
      entriesStream = dir.openChecksumInput(entriesFileName, IOContext.READONCE);
      this.version = CodecUtil.checkHeader(entriesStream, Lucene40CompoundReader.ENTRY_CODEC, Lucene40CompoundReader.VERSION_START, Lucene40CompoundReader.VERSION_CURRENT);
      const numEntries = entriesStream.readVInt();
      mapping = new Map();
      for (let i = 0; i < numEntries; i++) {
        const fileEntry = new FileEntry();
        const id = entriesStream.readString();
        const previous = mapping.get(id);
        mapping.set(id, fileEntry);
        if (previous !== undefined) {
          throw new CorruptIndexException("Duplicate cfs entry id=" + id + " in CFS ", entriesStream);
        }
        fileEntry.offset = Number(entriesStream.readLong());
        fileEntry.length = Number(entriesStream.readLong());
      }
      if (this.version >= Lucene40CompoundReader.VERSION_CHECKSUM) {
        CodecUtil.checkFooter(entriesStream);
      } else {
        CodecUtil.checkEOF(entriesStream);
      }
      success = true;
    } finally {
      if (success) {
        IOUtils.close(entriesStream);
      } else {
        IOUtils.closeWhileHandlingException(entriesStream);
      }
    }
    return mapping!;
  }

  getDirectory(): Directory {
    return this.directory;
  }

  getName(): string {
    return this.fileName;
  }

  close(): void {
    if (!this.isOpen) {
      // allow double close - usually to be consistent with other closeables
      return; // already closed
    }
    this.isOpen = false;
    IOUtils.close(this.handle);
  }

  openInput(name: string, _context: IOContext): IndexInput {
    this.ensureOpen();
    const id = IndexFileNames.stripSegmentName(name);
    const entry = this.entries.get(id);
    if (entry === undefined) {
      throw new FileNotFoundException("No sub-file with id " + id + " found (fileName=" + name + " files: [" + Array.from(this.entries.keys()).join(", ") + "])");
    }
    return this.handle.slice(name, entry.offset, entry.length);
  }

  /** Returns an array of strings, one for each file in the directory. */
  listAll(): string[] {
    this.ensureOpen();
    const res = Array.from(this.entries.keys());
    // Add the segment name
    const seg = IndexFileNames.parseSegmentName(this.fileName);
    for (let i = 0; i < res.length; i++) {
      res[i] = seg + res[i];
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
    this.ensureOpen();
    throw new UnsupportedOperationException();
  }

  sync(_names: Iterable<string>): void {
    throw new UnsupportedOperationException();
  }

  makeLock(_name: string): Lock {
    throw new UnsupportedOperationException();
  }

  override toString(): string {
    return 'CompoundFileDirectory(file="' + this.fileName + '" in dir=' + this.directory + ")";
  }
}
