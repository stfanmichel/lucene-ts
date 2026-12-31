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

// Port of org.apache.lucene.analysis.standard.StandardAnalyzer (Lucene 5.2.1).
// Deviations: only the Lucene >= 4.7 StandardTokenizer is supported (the StandardTokenizer40 branch for older matchVersions is not ported);
// the classpath/Path based stopword loading is replaced by the Reader constructor.

import type { Reader } from "../../io/Reader.js";
import { TokenStreamComponents } from "../Analyzer.js";
import { LowerCaseFilter } from "../core/LowerCaseFilter.js";
import { StopAnalyzer } from "../core/StopAnalyzer.js";
import { StopFilter } from "../core/StopFilter.js";
import type { TokenStream } from "../TokenStream.js";
import { CharArraySet } from "../util/CharArraySet.js";
import { StopwordAnalyzerBase } from "../util/StopwordAnalyzerBase.js";
import { StandardFilter } from "./StandardFilter.js";
import { StandardTokenizer } from "./StandardTokenizer.js";

/** Filters {@link StandardTokenizer} with {@link StandardFilter}, {@link LowerCaseFilter} and {@link StopFilter}, using a list of English stop words. */
export class StandardAnalyzer extends StopwordAnalyzerBase {
  /** Default maximum allowed token length */
  static readonly DEFAULT_MAX_TOKEN_LENGTH = 255;

  private maxTokenLength = StandardAnalyzer.DEFAULT_MAX_TOKEN_LENGTH;

  /** An unmodifiable set containing some common English words that are usually not useful for searching. */
  static readonly STOP_WORDS_SET: CharArraySet = StopAnalyzer.ENGLISH_STOP_WORDS_SET;

  /** Builds an analyzer with the given stop words (default: {@link #STOP_WORDS_SET}), or with the stop words read from a Reader. */
  constructor(stopWords: CharArraySet | Reader = StandardAnalyzer.STOP_WORDS_SET) {
    super(stopWords instanceof CharArraySet ? stopWords : StopwordAnalyzerBase.loadStopwordSet(stopWords));
  }

  /** Set maximum allowed token length. If a token is seen that exceeds this length then it is discarded. */
  setMaxTokenLength(length: number): void {
    this.maxTokenLength = length;
  }

  /** @see #setMaxTokenLength */
  getMaxTokenLength(): number {
    return this.maxTokenLength;
  }

  protected override createComponents(_fieldName: string): TokenStreamComponents {
    const src = new StandardTokenizer();
    src.setMaxTokenLength(this.maxTokenLength);
    let tok: TokenStream = new StandardFilter(src);
    tok = new LowerCaseFilter(tok);
    tok = new StopFilter(tok, this.stopwords);
    const analyzer = this;
    return new (class extends TokenStreamComponents {
      protected override setReader(reader: Reader): void {
        // So that if maxTokenLength was changed, the change takes effect next time tokenStream is called:
        src.setMaxTokenLength(analyzer.maxTokenLength);
        super.setReader(reader);
      }
    })(src, tok);
  }
}
