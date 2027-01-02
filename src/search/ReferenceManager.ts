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

// Port of org.apache.lucene.search.ReferenceManager (Lucene 5.2.1).
// Deviations: the JS runtime is single-threaded, so the ReentrantLock `refreshLock` is a plain flag (maybeRefresh() returns false when a refresh
// is already in progress, e.g. when called from a RefreshListener) and `synchronized` is dropped; java.io.Closeable -> Closeable.

import { IllegalArgumentException, IllegalStateException, NullPointerException } from "../errors.js";
import type { Closeable } from "../io/Closeable.js";
import { AlreadyClosedException } from "../store/AlreadyClosedException.js";

const REFERENCE_MANAGER_IS_CLOSED_MSG = "this ReferenceManager is closed";

/** Use to receive notification when a refresh has finished. See {@link ReferenceManager#addListener}. */
export interface RefreshListener {
  /** Called right before a refresh attempt starts. */
  beforeRefresh(): void;
  /** Called after the attempted refresh; if the refresh did open a new reference then didRefresh will be true and {@link ReferenceManager#acquire} is guaranteed to return the new reference. */
  afterRefresh(didRefresh: boolean): void;
}

/** Utility class to safely share instances of a certain type across multiple threads, while periodically refreshing them. */
export abstract class ReferenceManager<G> implements Closeable {
  protected current: G | null = null;

  private refreshing = false;
  private readonly refreshListeners: RefreshListener[] = [];

  private ensureOpen(): void {
    if (this.current === null) {
      throw new AlreadyClosedException(REFERENCE_MANAGER_IS_CLOSED_MSG);
    }
  }

  private swapReference(newReference: G | null): void {
    this.ensureOpen();
    const oldReference = this.current as G;
    this.current = newReference;
    this.release(oldReference);
  }

  /** Decrement reference counting on the given reference. */
  protected abstract decRef(reference: G): void;

  /** Refresh the given reference if needed. Returns null if no refresh was needed, otherwise a new refreshed reference. */
  protected abstract refreshIfNeeded(referenceToRefresh: G): G | null;

  /** Try to increment reference counting on the given reference. Returns true if the operation was successful. */
  protected abstract tryIncRef(reference: G): boolean;

  /** Obtain the current reference. You must match every call to acquire with one call to {@link #release}. */
  acquire(): G {
    let ref: G | null;
    do {
      ref = this.current;
      if (ref === null) {
        throw new AlreadyClosedException(REFERENCE_MANAGER_IS_CLOSED_MSG);
      }
      if (this.tryIncRef(ref)) {
        return ref;
      }
      if (this.getRefCount(ref) === 0 && this.current === ref) {
        throw new IllegalStateException(
          "The managed reference has already closed - this is likely a bug when the reference count is modified outside of the ReferenceManager",
        );
      }
    } while (true);
  }

  /** Closes this ReferenceManager to prevent future {@link #acquire()}ing. */
  close(): void {
    if (this.current !== null) {
      // make sure we can call this more than once
      // closeable javadoc says:
      // if this is already closed then invoking this method has no effect.
      this.swapReference(null);
      this.afterClose();
    }
  }

  /** Returns the current reference count of the given reference. */
  protected abstract getRefCount(reference: G): number;

  /** Called after close(), so subclass can free any resources. */
  protected afterClose(): void {}

  private doMaybeRefresh(): void {
    let refreshed = false;
    const reference = this.acquire();
    try {
      this.notifyRefreshListenersBefore();
      const newReference = this.refreshIfNeeded(reference);
      if (newReference !== null) {
        try {
          this.swapReference(newReference);
          refreshed = true;
        } finally {
          if (!refreshed) {
            this.release(newReference);
          }
        }
      }
    } finally {
      this.release(reference);
      this.notifyRefreshListenersRefreshed(refreshed);
    }
    this.afterMaybeRefresh();
  }

  /**
   * You must call this (or {@link #maybeRefreshBlocking()}), periodically, if you want that {@link #acquire()} will return refreshed instances.
   * Returns false if another refresh is already running.
   */
  maybeRefresh(): boolean {
    this.ensureOpen();
    if (this.refreshing) {
      return false;
    }
    this.refreshing = true;
    try {
      this.doMaybeRefresh();
    } finally {
      this.refreshing = false;
    }
    return true;
  }

  /** You must call this (or {@link #maybeRefresh()}), periodically, if you want that {@link #acquire()} will return refreshed instances. */
  maybeRefreshBlocking(): void {
    this.ensureOpen();
    if (this.refreshing) {
      // Java would block here until the other thread is done; with a single thread this can only be a re-entrant call.
      throw new IllegalStateException("maybeRefreshBlocking() called re-entrantly from a RefreshListener");
    }
    this.refreshing = true;
    try {
      this.doMaybeRefresh();
    } finally {
      this.refreshing = false;
    }
  }

  /** Called after a refresh was attempted, regardless of whether a new reference was in fact created. */
  protected afterMaybeRefresh(): void {}

  /** Release the reference previously obtained via {@link #acquire()}. */
  release(reference: G): void {
    if (reference === null || reference === undefined) {
      throw new IllegalArgumentException("reference must not be null");
    }
    this.decRef(reference);
  }

  private notifyRefreshListenersBefore(): void {
    for (const refreshListener of this.refreshListeners) {
      refreshListener.beforeRefresh();
    }
  }

  private notifyRefreshListenersRefreshed(didRefresh: boolean): void {
    for (const refreshListener of this.refreshListeners) {
      refreshListener.afterRefresh(didRefresh);
    }
  }

  /** Adds a listener, to be notified when a reference is refreshed/swapped. */
  addListener(listener: RefreshListener): void {
    if (listener === null || listener === undefined) {
      throw new NullPointerException("Listener cannot be null");
    }
    this.refreshListeners.push(listener);
  }

  /** Remove a listener added with {@link #addListener(RefreshListener)}. */
  removeListener(listener: RefreshListener): void {
    if (listener === null || listener === undefined) {
      throw new NullPointerException("Listener cannot be null");
    }
    const i = this.refreshListeners.indexOf(listener);
    if (i >= 0) this.refreshListeners.splice(i, 1);
  }
}
