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

// Port of org.apache.lucene.index.IndexCommit (Lucene 5.2.1).
// Deviations: hashCode is not ported (identity hash of the directory has no JS equivalent); compareTo returns -1/0/1.

import { UnsupportedOperationException } from "../errors.js";
import type { Directory } from "../store/Directory.js";
import type { SegmentsCommit } from "./SegmentInfos.js";

/**
 * Expert: represents a single commit into an index as seen by the {@link IndexDeletionPolicy} or {@link IndexReader}.
 * <p>Changes to the content of an index are made visible only after the writer who made that change commits by
 * writing a new segments file (<code>segments_N</code>). This point in time, when the action of writing of a new
 * segments file to the directory is completed, is an index commit.</p>
 */
export abstract class IndexCommit implements SegmentsCommit {
  /** Get the segments file (<code>segments_N</code>) associated with this commit point. */
  abstract getSegmentsFileName(): string;

  /** Returns all index files referenced by this commit point. */
  abstract getFileNames(): ReadonlySet<string> | readonly string[];

  /** Returns the {@link Directory} for the index. */
  abstract getDirectory(): Directory;

  /** Delete this commit point. */
  abstract delete(): void;

  /** Returns true if this commit should be deleted; this is only used by {@link IndexWriter} after invoking the {@link IndexDeletionPolicy}. */
  abstract isDeleted(): boolean;

  /** Returns number of segments referenced by this commit. */
  abstract getSegmentCount(): number;

  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Two IndexCommits are equal if both their Directory and versions are equal. */
  equals(other: unknown): boolean {
    if (other instanceof IndexCommit) {
      return other.getDirectory() === this.getDirectory() && other.getGeneration() === this.getGeneration();
    } else {
      return false;
    }
  }

  /** Returns the generation (the _N in segments_N) for this IndexCommit */
  abstract getGeneration(): number;

  /** Returns userData, previously passed to {@link IndexWriter.setCommitData} for this commit. */
  abstract getUserData(): ReadonlyMap<string, string>;

  compareTo(commit: IndexCommit): number {
    if (this.getDirectory() !== commit.getDirectory()) {
      throw new UnsupportedOperationException("cannot compare IndexCommits from different Directory instances");
    }

    const gen = this.getGeneration();
    const comgen = commit.getGeneration();
    return gen < comgen ? -1 : gen > comgen ? 1 : 0;
  }
}
