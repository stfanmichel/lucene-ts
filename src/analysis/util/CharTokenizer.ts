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

// Port of org.apache.lucene.analysis.util.CharTokenizer (Lucene 5.2.1).

import { Character } from "../../util/Character.js";
import type { AttributeFactory } from "../../util/AttributeFactory.js";
import { lassert } from "../../util/assertions.js";
import { CharTermAttribute } from "../tokenattributes/CharTermAttribute.js";
import { OffsetAttribute } from "../tokenattributes/OffsetAttribute.js";
import { Tokenizer } from "../Tokenizer.js";
import { CharacterUtils } from "./CharacterUtils.js";

const MAX_WORD_LEN = 255;
const IO_BUFFER_SIZE = 4096;

/** An abstract base class for simple, character-oriented tokenizers. */
export abstract class CharTokenizer extends Tokenizer {
  /** Creates a new {@link CharTokenizer} instance (optionally using the given {@link AttributeFactory}). */
  constructor(factory?: AttributeFactory) {
    if (factory === undefined) super();
    else super(factory);
  }

  private offset = 0;
  private bufferIndex = 0;
  private dataLen = 0;
  private finalOffset = 0;

  private readonly termAtt = this.addAttribute(CharTermAttribute);
  private readonly offsetAtt = this.addAttribute(OffsetAttribute);

  private readonly charUtils = CharacterUtils.getInstance();
  private readonly ioBuffer = CharacterUtils.newCharacterBuffer(IO_BUFFER_SIZE);

  /** Returns true iff a codepoint should be included in a token. */
  protected abstract isTokenChar(c: number): boolean;

  /** Called on each token character to normalize it before it is added to the token. The default implementation does nothing. */
  protected normalize(c: number): number {
    return c;
  }

  override incrementToken(): boolean {
    this.clearAttributes();
    let length = 0;
    let start = -1; // this variable is always initialized
    let end = -1;
    let buffer = this.termAtt.buffer();
    while (true) {
      if (this.bufferIndex >= this.dataLen) {
        this.offset += this.dataLen;
        this.charUtils.fill(this.ioBuffer, this.input); // read supplementary char aware with CharacterUtils
        if (this.ioBuffer.getLength() === 0) {
          this.dataLen = 0; // so next offset += dataLen won't decrement offset
          if (length > 0) {
            break;
          } else {
            this.finalOffset = this.correctOffset(this.offset);
            return false;
          }
        }
        this.dataLen = this.ioBuffer.getLength();
        this.bufferIndex = 0;
      }
      // use CharacterUtils here to support < 3.1 UTF-16 code unit behavior if the char based methods are gone
      const c = this.charUtils.codePointAt(this.ioBuffer.getBuffer(), this.bufferIndex, this.ioBuffer.getLength());
      const charCount = Character.charCount(c);
      this.bufferIndex += charCount;

      if (this.isTokenChar(c)) {
        // if it's a token char
        if (length === 0) {
          // start of token
          lassert(() => start === -1);
          start = this.offset + this.bufferIndex - charCount;
          end = start;
        } else if (length >= buffer.length - 1) {
          // check if a supplementary could run out of bounds
          buffer = this.termAtt.resizeBuffer(2 + length); // make sure a supplementary fits in the buffer
        }
        end += charCount;
        length += Character.toChars(this.normalize(c), buffer, length); // buffer it, normalized
        if (length >= MAX_WORD_LEN) {
          // buffer overflow! make sure to check for >= surrogate pair could break == test
          break;
        }
      } else if (length > 0) {
        // at non-Letter w/ chars
        break; // return 'em
      }
    }

    this.termAtt.setLength(length);
    lassert(() => start !== -1);
    this.finalOffset = this.correctOffset(end);
    this.offsetAtt.setOffset(this.correctOffset(start), this.finalOffset);
    return true;
  }

  override end(): void {
    super.end();
    // set final offset
    this.offsetAtt.setOffset(this.finalOffset, this.finalOffset);
  }

  override reset(): void {
    super.reset();
    this.bufferIndex = 0;
    this.offset = 0;
    this.dataLen = 0;
    this.finalOffset = 0;
    this.ioBuffer.reset(); // make sure to reset the IO buffer!!
  }
}
