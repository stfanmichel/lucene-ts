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

// Port of org.apache.lucene.analysis.core.LowerCaseFilter (Lucene 5.2.1).

import { CharTermAttribute } from "../tokenattributes/CharTermAttribute.js";
import { TokenFilter } from "../TokenFilter.js";
import type { TokenStream } from "../TokenStream.js";
import { CharacterUtils } from "../util/CharacterUtils.js";

/** Normalizes token text to lower case. */
export class LowerCaseFilter extends TokenFilter {
  private readonly charUtils = CharacterUtils.getInstance();
  private readonly termAtt = this.addAttribute(CharTermAttribute);

  /** Create a new LowerCaseFilter, that normalizes token text to lower case. */
  constructor(input: TokenStream) {
    super(input);
  }

  override incrementToken(): boolean {
    if (this.input.incrementToken()) {
      this.charUtils.toLowerCase(this.termAtt.buffer(), 0, this.termAtt.length());
      return true;
    }
    return false;
  }
}
