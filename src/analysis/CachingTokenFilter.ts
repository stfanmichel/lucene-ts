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

// Port of org.apache.lucene.analysis.CachingTokenFilter (Lucene 5.2.1).

import type { State } from "../util/AttributeSource.js";
import { TokenFilter } from "./TokenFilter.js";
import type { TokenStream } from "./TokenStream.js";

/** This class can be used if the token attributes of a TokenStream are intended to be consumed more than once. It caches all token attribute states locally in a List when the first call to {@link #incrementToken()} is called. */
export class CachingTokenFilter extends TokenFilter {
  private cache: State[] | null = null;
  private iterator = 0; // index of the next cached state to return
  private finalState: State | null = null;

  /** Create a new CachingTokenFilter around <code>input</code>, caching its token attributes, which can be replayed again after a call to {@link #reset()}. */
  constructor(input: TokenStream) {
    super(input);
  }

  /** Propagates reset if incrementToken has not yet been called. Otherwise it rewinds the iterator to the beginning of the cached list. */
  override reset(): void {
    if (this.cache === null) {
      // first time
      this.input.reset();
    } else {
      this.iterator = 0;
    }
  }

  /** The first time called, it'll read and cache all tokens from the input. */
  override incrementToken(): boolean {
    if (this.cache === null) {
      // first-time
      // fill cache lazily
      this.cache = [];
      this.fillCache();
      this.iterator = 0;
    }

    if (this.iterator >= this.cache.length) {
      // the cache is exhausted, return false
      return false;
    }
    // Since the TokenFilter can be reset, the tokens need to be preserved as immutable.
    this.restoreState(this.cache[this.iterator++]!);
    return true;
  }

  override end(): void {
    if (this.finalState !== null) {
      this.restoreState(this.finalState);
    }
  }

  private fillCache(): void {
    while (this.input.incrementToken()) {
      this.cache!.push(this.captureState()!);
    }
    // capture final state
    this.input.end();
    this.finalState = this.captureState();
  }

  /** If the underlying token stream was consumed and cached. */
  isCached(): boolean {
    return this.cache !== null;
  }
}
