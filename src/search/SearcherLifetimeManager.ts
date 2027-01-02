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

// Port of org.apache.lucene.search.SearcherLifetimeManager (Lucene 5.2.1).
// Deviations: single-threaded (no synchronized / ConcurrentHashMap: a Map keyed by the reader version); long versions are numbers;
// Pruner is an interface with PruneByAge as static class; System.nanoTime() -> process.hrtime.bigint().

import { IllegalArgumentException, IllegalStateException } from "../errors.js";
import type { DirectoryReader } from "../index/DirectoryReader.js";
import type { Closeable } from "../io/Closeable.js";
import { AlreadyClosedException } from "../store/AlreadyClosedException.js";
import type { IndexSearcher } from "./IndexSearcher.js";

const NANOS_PER_SEC = 1000000000.0;

function nanoTime(): number {
  return Number(process.hrtime.bigint());
}

/** Pruner interface: decides which searchers are pruned. */
export interface Pruner {
  /** Return true if this searcher should be removed. */
  doPrune(ageSec: number, searcher: IndexSearcher): boolean;
}

/** Simple pruner that drops any searcher older by more than the specified seconds, than the newest searcher. */
export class PruneByAge implements Pruner {
  private readonly maxAgeSec: number;

  constructor(maxAgeSec: number) {
    if (maxAgeSec < 0) {
      throw new IllegalArgumentException("maxAgeSec must be > 0 (got " + maxAgeSec + ")");
    }
    this.maxAgeSec = maxAgeSec;
  }

  doPrune(ageSec: number, _searcher: IndexSearcher): boolean {
    return ageSec > this.maxAgeSec;
  }
}

class SearcherTracker implements Closeable {
  readonly searcher: IndexSearcher;
  readonly recordTimeSec: number;
  readonly version: number;

  constructor(searcher: IndexSearcher) {
    this.searcher = searcher;
    this.version = (searcher.getIndexReader() as DirectoryReader).getVersion();
    searcher.getIndexReader().incRef();
    // Use nanoTime not currentTimeMillis since it [in theory] reduces risk from clock shift
    this.recordTimeSec = nanoTime() / NANOS_PER_SEC;
  }

  close(): void {
    this.searcher.getIndexReader().decRef();
  }
}

/** Keeps track of current plus old IndexSearchers, closing the old ones once they have timed out. */
export class SearcherLifetimeManager implements Closeable {
  static readonly NANOS_PER_SEC = NANOS_PER_SEC;
  static readonly PruneByAge = PruneByAge;

  private closed = false;
  private readonly searchers = new Map<number, SearcherTracker>();

  private ensureOpen(): void {
    if (this.closed) {
      throw new AlreadyClosedException("this SearcherLifetimeManager instance is closed");
    }
  }

  /** Records that you are now using this IndexSearcher. Returns the version you must give to {@link #acquire}. */
  record(searcher: IndexSearcher): number {
    this.ensureOpen();
    const version = (searcher.getIndexReader() as DirectoryReader).getVersion();
    const tracker = this.searchers.get(version);
    if (tracker === undefined) {
      this.searchers.set(version, new SearcherTracker(searcher));
    } else if (tracker.searcher !== searcher) {
      throw new IllegalArgumentException(
        "the provided searcher has the same underlying reader version yet the searcher instance differs from before (new=" +
          searcher +
          " vs old=" +
          tracker.searcher,
      );
    }
    return version;
  }

  /** Retrieve a previously recorded IndexSearcher, if it has not yet been closed. */
  acquire(version: number): IndexSearcher | null {
    this.ensureOpen();
    const tracker = this.searchers.get(version);
    if (tracker !== undefined && tracker.searcher.getIndexReader().tryIncRef()) {
      return tracker.searcher;
    }
    return null;
  }

  /** Release a searcher previously obtained from {@link #acquire}. */
  release(s: IndexSearcher): void {
    s.getIndexReader().decRef();
  }

  /** See {@link #prune}. */
  prune(pruner: Pruner): void {
    // Cannot just pass searchers.values() to ArrayList ctor (not thread-safe since the values can change while ArrayList is init'ing itself); must instead iterate ourselves:
    const trackers: SearcherTracker[] = [...this.searchers.values()];
    // stable sort, newest first (Java Collections.sort is stable too)
    trackers.sort((a, b) => (b.recordTimeSec < a.recordTimeSec ? -1 : b.recordTimeSec > a.recordTimeSec ? 1 : 0));
    let lastRecordTimeSec = 0.0;
    const now = nanoTime() / NANOS_PER_SEC;
    for (const tracker of trackers) {
      let ageSec: number;
      if (lastRecordTimeSec === 0.0) {
        ageSec = 0.0;
      } else {
        ageSec = now - lastRecordTimeSec;
      }
      // First tracker is always age 0.0 sec, since it's not "obsolete yet"; so it will never be pruned here.
      if (pruner.doPrune(ageSec, tracker.searcher)) {
        this.searchers.delete(tracker.version);
        tracker.close();
      }
      lastRecordTimeSec = tracker.recordTimeSec;
    }
  }

  /** Close this to future searching; any searches still in process in other threads won't be affected, and they should still call {@link #release} after they are done. */
  close(): void {
    this.closed = true;
    const toClose = [...this.searchers.values()];
    // Remove up front in case exc below, so we don't over-decRef on double-close:
    for (const tracker of toClose) {
      this.searchers.delete(tracker.version);
    }
    let first: unknown = null;
    for (const t of toClose) {
      try {
        t.close();
      } catch (e) {
        if (first === null) first = e;
      }
    }
    if (first !== null) throw first;
    if (this.searchers.size !== 0) {
      throw new IllegalStateException("another thread called record while this SearcherLifetimeManager instance was being closed; not all searchers were closed");
    }
  }
}
