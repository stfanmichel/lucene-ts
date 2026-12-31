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

// Port of org.apache.lucene.analysis.standard.StandardTokenizer (Lucene 5.2.1).
// Deviation: the default max token length (255) is a literal here instead of StandardAnalyzer.DEFAULT_MAX_TOKEN_LENGTH (avoids a circular import).

import { IllegalArgumentException } from "../../errors.js";
import type { AttributeFactory } from "../../util/AttributeFactory.js";
import { CharTermAttribute } from "../tokenattributes/CharTermAttribute.js";
import { OffsetAttribute } from "../tokenattributes/OffsetAttribute.js";
import { PositionIncrementAttribute } from "../tokenattributes/PositionIncrementAttribute.js";
import { TypeAttribute } from "../tokenattributes/TypeAttribute.js";
import { Tokenizer } from "../Tokenizer.js";
import { StandardTokenizerImpl } from "./StandardTokenizerImpl.js";

/** A grammar-based tokenizer constructed with JFlex (UAX#29 word break rules). */
export class StandardTokenizer extends Tokenizer {
  /** A private instance of the JFlex-constructed scanner */
  private scanner: StandardTokenizerImpl;

  static readonly ALPHANUM = 0;
  /** @deprecated */ static readonly APOSTROPHE = 1;
  /** @deprecated */ static readonly ACRONYM = 2;
  /** @deprecated */ static readonly COMPANY = 3;
  static readonly EMAIL = 4;
  /** @deprecated */ static readonly HOST = 5;
  static readonly NUM = 6;
  /** @deprecated */ static readonly CJ = 7;
  /** @deprecated */ static readonly ACRONYM_DEP = 8;
  static readonly SOUTHEAST_ASIAN = 9;
  static readonly IDEOGRAPHIC = 10;
  static readonly HIRAGANA = 11;
  static readonly KATAKANA = 12;
  static readonly HANGUL = 13;

  /** String token types that correspond to token type int constants */
  static readonly TOKEN_TYPES: readonly string[] = [
    "<ALPHANUM>",
    "<APOSTROPHE>",
    "<ACRONYM>",
    "<COMPANY>",
    "<EMAIL>",
    "<HOST>",
    "<NUM>",
    "<CJ>",
    "<ACRONYM_DEP>",
    "<SOUTHEAST_ASIAN>",
    "<IDEOGRAPHIC>",
    "<HIRAGANA>",
    "<KATAKANA>",
    "<HANGUL>",
  ];

  private skippedPositions = 0;

  private maxTokenLength = 255;

  private readonly termAtt = this.addAttribute(CharTermAttribute);
  private readonly offsetAtt = this.addAttribute(OffsetAttribute);
  private readonly posIncrAtt = this.addAttribute(PositionIncrementAttribute);
  private readonly typeAtt = this.addAttribute(TypeAttribute);

  /** Set the max allowed token length. Any token longer than this is skipped. */
  setMaxTokenLength(length: number): void {
    if (length < 1) throw new IllegalArgumentException("maxTokenLength must be greater than zero");
    this.maxTokenLength = length;
    this.scanner.setBufferSize(Math.min(length, 1024 * 1024)); // limit buffer size to 1M chars
  }

  /** @see #setMaxTokenLength */
  getMaxTokenLength(): number {
    return this.maxTokenLength;
  }

  /** Creates a new instance of the {@link StandardTokenizer} (optionally with the given AttributeFactory). */
  constructor(factory?: AttributeFactory) {
    if (factory === undefined) super();
    else super(factory);
    this.scanner = new StandardTokenizerImpl(this.input);
  }

  override incrementToken(): boolean {
    this.clearAttributes();
    this.skippedPositions = 0;

    while (true) {
      const tokenType = this.scanner.getNextToken();

      if (tokenType === StandardTokenizerImpl.YYEOF) return false;

      if (this.scanner.yylength() <= this.maxTokenLength) {
        this.posIncrAtt.setPositionIncrement(this.skippedPositions + 1);
        this.scanner.getText(this.termAtt);
        const start = this.scanner.yychar();
        this.offsetAtt.setOffset(this.correctOffset(start), this.correctOffset(start + this.termAtt.length()));
        // This 'if' should be removed in the next release. For now, it converts invalid acronyms to HOST.
        this.typeAtt.setType(StandardTokenizer.TOKEN_TYPES[tokenType]!);
        return true;
      }
      // When we skip a too-long term, we still increment the position increment
      this.skippedPositions++;
    }
  }

  override end(): void {
    super.end();
    // set final offset
    const finalOffset = this.correctOffset(this.scanner.yychar() + this.scanner.yylength());
    this.offsetAtt.setOffset(finalOffset, finalOffset);
    // adjust any skipped tokens
    this.posIncrAtt.setPositionIncrement(this.posIncrAtt.getPositionIncrement() + this.skippedPositions);
  }

  override close(): void {
    super.close();
    this.scanner.yyreset(this.input);
  }

  override reset(): void {
    super.reset();
    this.scanner.yyreset(this.input);
    this.skippedPositions = 0;
  }
}
