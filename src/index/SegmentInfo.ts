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

// Port of org.apache.lucene.index.SegmentInfo (Lucene 5.2.1).
//
// Deviations: package-private members (setDiagnostics, setUseCompoundFile, setMaxDoc, namedForThisSegment) are
// public with @internal; hashCode() has no JS equivalent (dir.hashCode() is an identity hash) and is omitted;
// attributes/diagnostics are JS Maps (insertion ordered); files() returns the live set typed as read-only instead
// of Collections.unmodifiableSet.

import { IllegalArgumentException, IllegalStateException, NullPointerException } from "../errors.js";
import type { Codec } from "../codecs/Codec.js";
import type { Directory } from "../store/Directory.js";
import { TrackingDirectoryWrapper } from "../store/TrackingDirectoryWrapper.js";
import { lassert } from "../util/assertions.js";
import { StringHelper } from "../util/StringHelper.js";
import type { Version } from "../util/Version.js";
import { IndexFileNames } from "./IndexFileNames.js";

function requireNonNull<T>(o: T | null | undefined): T {
  if (o === null || o === undefined) throw new NullPointerException();
  return o;
}

/**
 * Information about a segment such as its name, directory, and files related to the segment.
 */
export class SegmentInfo {
  // TODO: remove these from this class, for now this is the representation
  /** Used by some member fields to mean not present (e.g., norms, deletions). */
  static readonly NO = -1; // e.g. no norms; no deletes;

  /** Used by some member fields to mean present (e.g., norms, deletions). */
  static readonly YES = 1; // e.g. have norms; have deletes;

  /** Unique segment name in the directory. */
  readonly name: string;

  private maxDoc_: number; // number of docs in seg

  /** Where this segment resides. */
  readonly dir: Directory;

  private isCompoundFile: boolean;

  private readonly id: Uint8Array | null;

  private codec: Codec | null;

  private diagnostics: Map<string, string>;

  private readonly attributes: Map<string, string>;

  // Tracks the Lucene version this segment was created with, since 3.1. Null indicates an older than 3.0 index, and
  // it's used to detect a too old index. The format expected is "x.y" - "2.x" for pre-3.0 indexes (or null), and
  // specific versions afterwards ("3.0.0", "3.1.0" etc.).
  // see o.a.l.util.Version.
  private version: Version;

  /** @internal Sets the diagnostics. */
  setDiagnostics(diagnostics: Map<string, string>): void {
    this.diagnostics = requireNonNull(diagnostics);
  }

  /** Returns diagnostics saved into the segment when it was written. */
  getDiagnostics(): Map<string, string> {
    return this.diagnostics;
  }

  /**
   * Construct a new complete SegmentInfo instance from input.
   * <p>Note: this is public only to allow access from the codecs package.</p>
   */
  constructor(
    dir: Directory,
    version: Version,
    name: string,
    maxDoc: number,
    isCompoundFile: boolean,
    codec: Codec | null,
    diagnostics: Map<string, string>,
    id: Uint8Array | null,
    attributes: Map<string, string>,
  ) {
    lassert(() => !(dir instanceof TrackingDirectoryWrapper));
    this.dir = requireNonNull(dir);
    this.version = requireNonNull(version);
    this.name = requireNonNull(name);
    this.maxDoc_ = maxDoc;
    this.isCompoundFile = isCompoundFile;
    this.codec = codec;
    this.diagnostics = requireNonNull(diagnostics);
    this.id = id;
    if (id !== null && id.length !== StringHelper.ID_LENGTH) {
      throw new IllegalArgumentException("invalid id: [" + Array.from(id, (b) => (b << 24) >> 24).join(", ") + "]");
    }
    this.attributes = requireNonNull(attributes);
  }

  /** @internal Mark whether this segment is stored as a compound file. */
  setUseCompoundFile(isCompoundFile: boolean): void {
    this.isCompoundFile = isCompoundFile;
  }

  /** Returns true if this segment is stored as a compound file; else, false. */
  getUseCompoundFile(): boolean {
    return this.isCompoundFile;
  }

  /** Can only be called once. */
  setCodec(codec: Codec | null): void {
    lassert(() => this.codec === null);
    if (codec === null || codec === undefined) {
      throw new IllegalArgumentException("codec must be non-null");
    }
    this.codec = codec;
  }

  /** Return {@link Codec} that wrote this segment. */
  getCodec(): Codec | null {
    return this.codec;
  }

  /** Returns number of documents in this segment (deletions are not taken into account). */
  maxDoc(): number {
    if (this.maxDoc_ === -1) {
      throw new IllegalStateException("maxDoc isn't set yet");
    }
    return this.maxDoc_;
  }

  /** @internal Sets the max doc; can only be called once. */
  setMaxDoc(maxDoc: number): void {
    if (this.maxDoc_ !== -1) {
      throw new IllegalStateException("maxDoc was already set: this.maxDoc=" + this.maxDoc_ + " vs maxDoc=" + maxDoc);
    }
    this.maxDoc_ = maxDoc;
  }

  /** Return all files referenced by this SegmentInfo. */
  files(): ReadonlySet<string> {
    if (this.setFiles_ === null) {
      throw new IllegalStateException("files were not computed yet");
    }
    return this.setFiles_;
  }

  toString(): string;
  /** @deprecated Java's toString(Directory, int); the directory is ignored. */
  toString(dir: Directory, delCount: number): string;
  /** Used for debugging. Format may suddenly change. */
  toString(delCount: number): string;
  toString(a?: Directory | number, b?: number): string {
    const delCount = typeof a === "number" ? a : b === undefined ? 0 : b;
    let s = this.name + "(" + (this.version === null ? "?" : this.version.toString()) + "):";
    s += this.getUseCompoundFile() ? "c" : "C";
    s += this.maxDoc_;
    if (delCount !== 0) {
      s += "/" + delCount;
    }
    return s;
  }

  /** We consider another SegmentInfo instance equal if it has the same dir and same name. */
  equals(obj: unknown): boolean {
    if (this === obj) return true;
    if (obj instanceof SegmentInfo) {
      return obj.dir === this.dir && obj.name === this.name;
    }
    return false;
  }

  /** Used by DefaultIndexingChain to set the version of a segment (only before the segment is written). */
  getVersion(): Version {
    return this.version;
  }

  /** Return the id that uniquely identifies this segment. */
  getId(): Uint8Array | null {
    return this.id === null ? null : this.id.slice();
  }

  private setFiles_: Set<string> | null = null;

  /** Sets the files written for this segment. */
  setFiles(files: Iterable<string>): void {
    this.setFiles_ = new Set();
    this.addFiles(files);
  }

  /** Add these files to the set of files written for this segment. */
  addFiles(files: Iterable<string>): void {
    const list = Array.from(files);
    this.checkFileNames(list);
    for (const f of list) {
      this.setFiles_!.add(this.namedForThisSegment(f));
    }
  }

  /** Add this file to the set of files written for this segment. */
  addFile(file: string): void {
    this.checkFileNames([file]);
    this.setFiles_!.add(this.namedForThisSegment(file));
  }

  private checkFileNames(files: Iterable<string>): void {
    for (const file of files) {
      if (!IndexFileNames.CODEC_FILE_PATTERN.test(file)) {
        throw new IllegalArgumentException(
          "invalid codec filename '" + file + "', must match: " + SegmentInfo.CODEC_FILE_PATTERN_STRING,
        );
      }
    }
  }

  /** Java's Pattern.pattern() of IndexFileNames.CODEC_FILE_PATTERN, for error messages. */
  private static readonly CODEC_FILE_PATTERN_STRING = "_[a-z0-9]+(_.*)?\\..*";

  /** @internal strips the segment name of file and prefixes this segment's name. */
  namedForThisSegment(file: string): string {
    return this.name + IndexFileNames.stripSegmentName(file);
  }

  /** Get a codec attribute value, or null if it does not exist */
  getAttribute(key: string): string | null {
    const v = this.attributes.get(key);
    return v === undefined ? null : v;
  }

  /**
   * Puts a codec attribute value.
   * <p>This is a key-value mapping for the field that the codec can use to store additional metadata, and will be
   * available to the codec when reading the segment via {@link getAttribute}</p>
   * <p>If a value already exists for the field, it will be replaced with the new value.</p>
   * @return the previous value, or null
   */
  putAttribute(key: string, value: string): string | null {
    const prev = this.attributes.get(key);
    this.attributes.set(key, value);
    return prev === undefined ? null : prev;
  }

  /** Returns the internal codec attributes map. */
  getAttributes(): Map<string, string> {
    return this.attributes;
  }
}
