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

// Port of org.apache.lucene.analysis.core.StopAnalyzer (Lucene 5.2.1).
// Deviations: the Path based constructor is not ported (use the Reader one).

import type { Reader } from "../../io/Reader.js";
import { TokenStreamComponents } from "../Analyzer.js";
import { CharArraySet } from "../util/CharArraySet.js";
import { StopwordAnalyzerBase } from "../util/StopwordAnalyzerBase.js";
import { LowerCaseTokenizer } from "./LowerCaseTokenizer.js";
import { StopFilter } from "./StopFilter.js";

const stopWords = [
  "a", "an", "and", "are", "as", "at", "be", "but", "by",
  "for", "if", "in", "into", "is", "it",
  "no", "not", "of", "on", "or", "such",
  "that", "the", "their", "then", "there", "these",
  "they", "this", "to", "was", "will", "with",
];

/** Filters {@link LetterTokenizer} with {@link LowerCaseFilter} and {@link StopFilter}. */
export class StopAnalyzer extends StopwordAnalyzerBase {
  /** An unmodifiable set containing some common English words that are not usually useful for searching. */
  static readonly ENGLISH_STOP_WORDS_SET: CharArraySet = CharArraySet.unmodifiableSet(new CharArraySet(stopWords, false));

  /** Builds an analyzer which removes words in {@link #ENGLISH_STOP_WORDS_SET}, or the given stop words / stop words read from a Reader (one per line). */
  constructor(stopWords: CharArraySet | Reader = StopAnalyzer.ENGLISH_STOP_WORDS_SET) {
    super(stopWords instanceof CharArraySet ? stopWords : StopwordAnalyzerBase.loadStopwordSet(stopWords));
  }

  protected override createComponents(_fieldName: string): TokenStreamComponents {
    const source = new LowerCaseTokenizer();
    return new TokenStreamComponents(source, new StopFilter(source, this.stopwords));
  }
}
