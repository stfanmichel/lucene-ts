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

// Port of org.apache.lucene.util.CloseableThreadLocal (Lucene 5.2.1).
// The runtime is single-threaded: there is one slot, created lazily by initialValue(). close() drops the value (like
// Java it does not close it) and later get() calls return null.

import type { Closeable } from "../io/Closeable.js";

/** Java's ThreadLocal wrapper that can be closed: the value is released. */
export class CloseableThreadLocal<T> implements Closeable {
  private value: T | null | undefined = undefined;
  private closed = false;
  private readonly init: (() => T | null) | null;

  /** @param initialValue replaces overriding the protected Java method initialValue() */
  constructor(initialValue?: () => T | null) {
    this.init = initialValue ?? null;
  }

  protected initialValue(): T | null {
    return this.init === null ? null : this.init();
  }

  get(): T | null {
    if (this.closed) return null;
    if (this.value === undefined) {
      this.value = this.initialValue();
    }
    return this.value as T | null;
  }

  set(object: T | null): void {
    if (!this.closed) this.value = object;
  }

  close(): void {
    // Clear the hard refs; then, the only remaining refs to the things we were holding onto will be in the other threads
    this.closed = true;
    this.value = null;
  }
}
