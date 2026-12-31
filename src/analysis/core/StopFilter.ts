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

// Port of org.apache.lucene.analysis.core.StopFilter (Lucene 5.2.1).

import { CharTermAttribute } from "../tokenattributes/CharTermAttribute.js";
import type { TokenStream } from "../TokenStream.js";
import { CharArraySet } from "../util/CharArraySet.js";
import { FilteringTokenFilter } from "../util/FilteringTokenFilter.js";

/** Removes stop words from a token stream. */
export class StopFilter extends FilteringTokenFilter {
  private readonly stopWords: CharArraySet;
  private readonly termAtt = this.addAttribute(CharTermAttribute);

  /** Constructs a filter which removes words from the input TokenStream that are named in the Set. */
  constructor(input: TokenStream, stopWords: CharArraySet) {
    super(input);
    this.stopWords = stopWords;
  }

  /** Builds a Set from an array of stop words, appropriate for passing into the StopFilter constructor (or a list, with optional ignoreCase). */
  static makeStopSet(stopWords: readonly unknown[] | Iterable<unknown>, ignoreCase = false): CharArraySet {
    const arr = Array.from(stopWords);
    const stopSet = new CharArraySet(arr.length, ignoreCase);
    stopSet.addAll(arr);
    return stopSet;
  }

  /** Returns the next input Token whose term() is not a stop word. */
  protected override accept(): boolean {
    return !this.stopWords.contains(this.termAtt.buffer(), 0, this.termAtt.length());
  }
}
