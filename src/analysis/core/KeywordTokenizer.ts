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

// Port of org.apache.lucene.analysis.core.KeywordTokenizer (Lucene 5.2.1).

import { IllegalArgumentException } from "../../errors.js";
import type { AttributeFactory } from "../../util/AttributeFactory.js";
import { CharTermAttribute } from "../tokenattributes/CharTermAttribute.js";
import { OffsetAttribute } from "../tokenattributes/OffsetAttribute.js";
import { Tokenizer } from "../Tokenizer.js";

/** Emits the entire input as a single token. */
export class KeywordTokenizer extends Tokenizer {
  /** Default read buffer size */
  static readonly DEFAULT_BUFFER_SIZE = 256;

  private done = false;
  private finalOffset = 0;
  private readonly termAtt = this.addAttribute(CharTermAttribute);
  private readonly offsetAtt = this.addAttribute(OffsetAttribute);

  constructor();
  constructor(bufferSize: number);
  constructor(factory: AttributeFactory, bufferSize: number);
  constructor(a?: number | AttributeFactory, b?: number) {
    if (a === undefined || typeof a === "number") super();
    else super(a);
    const bufferSize = typeof a === "number" ? a : b !== undefined ? b : KeywordTokenizer.DEFAULT_BUFFER_SIZE;
    if (bufferSize <= 0) throw new IllegalArgumentException("bufferSize must be > 0");
    this.termAtt.resizeBuffer(bufferSize);
  }

  override incrementToken(): boolean {
    if (!this.done) {
      this.clearAttributes();
      this.done = true;
      let upto = 0;
      let buffer = this.termAtt.buffer();
      while (true) {
        const length = this.input.read(buffer, upto, buffer.length - upto);
        if (length === -1) break;
        upto += length;
        if (upto === buffer.length) buffer = this.termAtt.resizeBuffer(1 + buffer.length);
      }
      this.termAtt.setLength(upto);
      this.finalOffset = this.correctOffset(upto);
      this.offsetAtt.setOffset(this.correctOffset(0), this.finalOffset);
      return true;
    }
    return false;
  }

  override end(): void {
    super.end();
    // set final offset
    this.offsetAtt.setOffset(this.finalOffset, this.finalOffset);
  }

  override reset(): void {
    super.reset();
    this.done = false;
  }
}
