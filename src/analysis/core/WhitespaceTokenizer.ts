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

// Port of org.apache.lucene.analysis.core.WhitespaceTokenizer (Lucene 5.2.1).

import type { AttributeFactory } from "../../util/AttributeFactory.js";
import { Character } from "../../util/Character.js";
import { CharTokenizer } from "../util/CharTokenizer.js";

/** A WhitespaceTokenizer is a tokenizer that divides text at whitespace. */
export class WhitespaceTokenizer extends CharTokenizer {
  constructor(factory?: AttributeFactory) {
    super(factory);
  }

  /** Collects only characters which do not satisfy {@link Character#isWhitespace(int)}. */
  protected override isTokenChar(c: number): boolean {
    return !Character.isWhitespace(c);
  }
}
