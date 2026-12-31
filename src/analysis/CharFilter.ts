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

// Port of org.apache.lucene.analysis.CharFilter (Lucene 5.2.1).

import { Reader } from "../io/Reader.js";

/** Subclasses of CharFilter can be chained to filter a Reader They can be used as {@link java.io.Reader} with additional offset correction. {@link Tokenizer}s will automatically use {@link #correctOffset} if a CharFilter subclass is used. */
export abstract class CharFilter extends Reader {
  /** The underlying character-input stream. */
  protected readonly input: Reader;

  /** Create a new CharFilter wrapping the provided reader. */
  constructor(input: Reader) {
    super();
    this.input = input;
  }

  /** Closes the underlying input stream. */
  close(): void {
    this.input.close();
  }

  /** Subclasses override to correct the current offset. */
  protected abstract correct(currentOff: number): number;

  /** Chains the corrected offset through the input CharFilter(s). */
  correctOffset(currentOff: number): number {
    const corrected = this.correct(currentOff);
    return this.input instanceof CharFilter ? this.input.correctOffset(corrected) : corrected;
  }
}
