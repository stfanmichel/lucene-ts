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

// Port of org.apache.lucene.queryparser.classic.QueryParserConstants (Lucene 5.2.1, JavaCC generated).

/** Token literal values and constants. */
export const QueryParserConstants = {
  /** End of File. */
  EOF: 0,
  _NUM_CHAR: 1,
  _ESCAPED_CHAR: 2,
  _TERM_START_CHAR: 3,
  _TERM_CHAR: 4,
  _WHITESPACE: 5,
  _QUOTED_CHAR: 6,
  AND: 8,
  OR: 9,
  NOT: 10,
  PLUS: 11,
  MINUS: 12,
  BAREOPER: 13,
  LPAREN: 14,
  RPAREN: 15,
  COLON: 16,
  STAR: 17,
  CARAT: 18,
  QUOTED: 19,
  TERM: 20,
  FUZZY_SLOP: 21,
  PREFIXTERM: 22,
  WILDTERM: 23,
  REGEXPTERM: 24,
  RANGEIN_START: 25,
  RANGEEX_START: 26,
  NUMBER: 27,
  RANGE_TO: 28,
  RANGEIN_END: 29,
  RANGEEX_END: 30,
  RANGE_QUOTED: 31,
  RANGE_GOOP: 32,
  /** Lexical state. */
  Boost: 0,
  Range: 1,
  DEFAULT: 2,
  /** Literal token values. */
  tokenImage: [
    "<EOF>",
    "<_NUM_CHAR>",
    "<_ESCAPED_CHAR>",
    "<_TERM_START_CHAR>",
    "<_TERM_CHAR>",
    "<_WHITESPACE>",
    "<_QUOTED_CHAR>",
    "<token of kind 7>",
    "<AND>",
    "<OR>",
    "<NOT>",
    '"+"',
    '"-"',
    "<BAREOPER>",
    '"("',
    '")"',
    '":"',
    '"*"',
    '"^"',
    "<QUOTED>",
    "<TERM>",
    "<FUZZY_SLOP>",
    "<PREFIXTERM>",
    "<WILDTERM>",
    "<REGEXPTERM>",
    '"["',
    '"{"',
    "<NUMBER>",
    '"TO"',
    '"]"',
    '"}"',
    "<RANGE_QUOTED>",
    "<RANGE_GOOP>",
  ] as readonly string[],
} as const;
