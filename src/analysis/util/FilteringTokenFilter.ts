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

// Port of org.apache.lucene.analysis.util.FilteringTokenFilter (Lucene 5.2.1).

import { PositionIncrementAttribute } from "../tokenattributes/PositionIncrementAttribute.js";
import { TokenFilter } from "../TokenFilter.js";
import type { TokenStream } from "../TokenStream.js";

/** Abstract base class for TokenFilters that may remove tokens. You have to implement {@link #accept} and return a boolean if the current token should be preserved. */
export abstract class FilteringTokenFilter extends TokenFilter {
  private readonly posIncrAtt = this.addAttribute(PositionIncrementAttribute);
  private skippedPositions = 0;

  /** Create a new {@link FilteringTokenFilter}. */
  constructor(input: TokenStream) {
    super(input);
  }

  /** Override this method and return if the current input token should be returned by {@link #incrementToken}. */
  protected abstract accept(): boolean;

  override incrementToken(): boolean {
    this.skippedPositions = 0;
    while (this.input.incrementToken()) {
      if (this.accept()) {
        if (this.skippedPositions !== 0) {
          this.posIncrAtt.setPositionIncrement(this.posIncrAtt.getPositionIncrement() + this.skippedPositions);
        }
        return true;
      }
      this.skippedPositions += this.posIncrAtt.getPositionIncrement();
    }
    // reached EOS -- return false
    return false;
  }

  override reset(): void {
    super.reset();
    this.skippedPositions = 0;
  }

  override end(): void {
    super.end();
    this.posIncrAtt.setPositionIncrement(this.posIncrAtt.getPositionIncrement() + this.skippedPositions);
  }
}
