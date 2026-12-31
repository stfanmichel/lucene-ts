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

// Port of org.apache.lucene.analysis.standard.StandardTokenizerImpl (Lucene 5.2.1), the JFlex-generated UAX#29 scanner.
// Generated from the Java source: the packed DFA tables are the same (run-length encoded) numbers as the Java string literals.
// Deviations: char[] is a Uint16Array; the token type constants are literals (identical to the StandardTokenizer constants) to avoid a
// circular import; ZZ_CMAP (a 0x110000 entry table) is unpacked lazily on first use.

import type { Reader } from "../../io/Reader.js";
import { CharTermAttribute } from "../tokenattributes/CharTermAttribute.js";
import { Character } from "../../util/Character.js";

/** This character denotes the end of file */
const YYEOF = -1;

/** lexical states */
const YYINITIAL = 0;

/** ZZ_LEXSTATE[l] is the state in the DFA for the lexical state l */
const ZZ_LEXSTATE = [0, 0];

const ZZ_CMAP_PACKED = [
  34,0,1,13,4,0,1,12,4,0,1,7,1,0,1,8,1,0,10,4,1,6,1,7,5,0,26,1,4,0,1,9,1,0,26,1,47,0,1,1,2,0,1,3,7,0,1,1,1,0,1,
  6,2,0,1,1,5,0,23,1,1,0,31,1,1,0,458,1,4,0,12,1,5,0,1,6,8,0,5,1,7,0,1,1,1,0,1,1,17,0,112,3,5,1,1,0,2,1,2,0,4,1,
  1,7,7,0,1,1,1,6,3,1,1,0,1,1,1,0,20,1,1,0,83,1,1,0,139,1,1,0,7,3,158,1,9,0,38,1,2,0,1,1,7,0,39,1,1,0,1,7,7,0,
  45,3,1,0,1,3,1,0,2,3,1,0,2,3,1,0,1,3,8,0,27,14,5,0,3,14,1,1,1,6,11,0,5,3,7,0,2,7,2,0,11,3,1,0,1,3,3,0,43,1,21,
  3,10,4,1,0,1,4,1,7,1,0,2,1,1,3,99,1,1,0,1,1,8,3,1,0,6,3,2,1,2,3,1,0,4,3,2,1,10,4,3,1,2,0,1,1,15,0,1,3,1,1,1,3,
  30,1,27,3,2,0,89,1,11,3,1,1,14,0,10,4,33,1,9,3,2,1,2,0,1,7,1,0,1,1,5,0,22,1,4,3,1,1,9,3,1,1,3,3,1,1,5,3,18,0,
  25,1,3,3,68,0,1,1,1,0,11,1,55,0,27,3,1,0,4,3,54,1,3,3,1,1,18,3,1,1,7,3,10,1,2,3,2,0,10,4,1,0,7,1,1,0,7,1,1,0,
  3,3,1,0,8,1,2,0,2,1,2,0,22,1,1,0,7,1,1,0,1,1,3,0,4,1,2,0,1,3,1,1,7,3,2,0,2,3,2,0,3,3,1,1,8,0,1,3,4,0,2,1,1,0,
  3,1,2,3,2,0,10,4,2,1,15,0,3,3,1,0,6,1,4,0,2,1,2,0,22,1,1,0,7,1,1,0,2,1,1,0,2,1,1,0,2,1,2,0,1,3,1,0,5,3,4,0,2,
  3,2,0,3,3,3,0,1,3,7,0,4,1,1,0,1,1,7,0,10,4,2,3,3,1,1,3,11,0,3,3,1,0,9,1,1,0,3,1,1,0,22,1,1,0,7,1,1,0,2,1,1,0,
  5,1,2,0,1,3,1,1,8,3,1,0,3,3,1,0,3,3,2,0,1,1,15,0,2,1,2,3,2,0,10,4,17,0,3,3,1,0,8,1,2,0,2,1,2,0,22,1,1,0,7,1,1,
  0,2,1,1,0,5,1,2,0,1,3,1,1,7,3,2,0,2,3,2,0,3,3,8,0,2,3,4,0,2,1,1,0,3,1,2,3,2,0,10,4,1,0,1,1,16,0,1,3,1,1,1,0,6,
  1,3,0,3,1,1,0,4,1,3,0,2,1,1,0,1,1,1,0,2,1,3,0,2,1,3,0,3,1,3,0,12,1,4,0,5,3,3,0,3,3,1,0,4,3,2,0,1,1,6,0,1,3,14,
  0,10,4,17,0,3,3,1,0,8,1,1,0,3,1,1,0,23,1,1,0,10,1,1,0,5,1,3,0,1,1,7,3,1,0,3,3,1,0,4,3,7,0,2,3,1,0,2,1,6,0,2,1,
  2,3,2,0,10,4,18,0,2,3,1,0,8,1,1,0,3,1,1,0,23,1,1,0,10,1,1,0,5,1,2,0,1,3,1,1,7,3,1,0,3,3,1,0,4,3,7,0,2,3,7,0,1,
  1,1,0,2,1,2,3,2,0,10,4,1,0,2,1,15,0,2,3,1,0,8,1,1,0,3,1,1,0,41,1,2,0,1,1,7,3,1,0,3,3,1,0,4,3,1,1,8,0,1,3,8,0,
  2,1,2,3,2,0,10,4,10,0,6,1,2,0,2,3,1,0,18,1,3,0,24,1,1,0,9,1,1,0,1,1,2,0,7,1,3,0,1,3,4,0,6,3,1,0,1,3,1,0,8,3,
  18,0,2,3,13,0,48,16,1,17,2,16,7,17,5,0,7,16,8,17,1,0,10,4,39,0,2,16,1,0,1,16,2,0,2,16,1,0,1,16,2,0,1,16,6,0,4,
  16,1,0,7,16,1,0,3,16,1,0,1,16,1,0,1,16,2,0,2,16,1,0,4,16,1,17,2,16,6,17,1,0,2,17,1,16,2,0,5,16,1,0,1,16,1,0,6,
  17,2,0,10,4,2,0,4,16,32,0,1,1,23,0,2,3,6,0,10,4,11,0,1,3,1,0,1,3,1,0,1,3,4,0,2,3,8,1,1,0,36,1,4,0,20,3,1,0,2,
  3,5,1,11,3,1,0,36,3,9,0,1,3,57,0,43,16,20,17,1,16,10,4,6,0,6,16,4,17,4,16,3,17,1,16,3,17,2,16,7,17,3,16,4,17,
  13,16,12,17,1,16,1,17,10,4,4,17,2,16,38,1,1,0,1,1,5,0,1,1,2,0,43,1,1,0,4,1,256,2,73,1,1,0,4,1,2,0,7,1,1,0,1,1,
  1,0,4,1,2,0,41,1,1,0,4,1,2,0,33,1,1,0,4,1,2,0,7,1,1,0,1,1,1,0,4,1,2,0,15,1,1,0,57,1,1,0,4,1,2,0,67,1,2,0,3,3,
  32,0,16,1,16,0,85,1,12,0,620,1,2,0,17,1,1,0,26,1,5,0,75,1,3,0,3,1,15,0,13,1,1,0,4,1,3,3,11,0,18,1,3,3,11,0,18,
  1,2,3,12,0,13,1,1,0,3,1,1,0,2,3,12,0,52,16,32,17,3,0,1,16,4,0,1,16,1,17,2,0,10,4,33,0,4,3,1,0,10,4,6,0,88,1,8,
  0,41,1,1,3,1,1,5,0,70,1,10,0,29,1,3,0,12,3,4,0,12,3,10,0,10,4,30,16,2,0,5,16,11,0,44,16,4,0,17,17,7,16,2,17,6,
  0,10,4,1,16,3,0,2,16,32,0,23,1,5,3,4,0,53,16,10,17,1,0,29,17,2,0,1,3,10,4,6,0,10,4,6,0,14,16,82,0,5,3,47,1,17,
  3,7,1,4,0,10,4,17,0,9,3,12,0,3,3,30,1,13,3,2,1,10,4,44,1,14,3,12,0,36,1,20,3,8,0,10,4,3,0,3,1,10,4,36,1,82,0,
  3,3,1,0,21,3,4,1,1,3,4,1,3,3,2,1,9,0,192,1,39,3,21,0,4,3,278,1,2,0,6,1,2,0,38,1,2,0,6,1,2,0,8,1,1,0,1,1,1,0,1,
  1,1,0,1,1,1,0,31,1,2,0,53,1,1,0,7,1,1,0,1,1,3,0,3,1,1,0,7,1,3,0,4,1,2,0,6,1,4,0,13,1,5,0,3,1,1,0,7,1,15,0,4,3,
  8,0,2,8,10,0,1,8,2,0,1,6,2,0,5,3,16,0,2,9,3,0,1,7,15,0,1,9,11,0,5,3,1,0,10,3,1,0,1,1,13,0,1,1,16,0,13,1,51,0,
  33,3,17,0,1,1,4,0,1,1,2,0,10,1,1,0,1,1,3,0,5,1,6,0,1,1,1,0,1,1,1,0,1,1,1,0,4,1,1,0,11,1,2,0,4,1,5,0,5,1,4,0,1,
  1,17,0,41,1,813,0,52,1,1814,0,47,1,1,0,47,1,1,0,133,1,6,0,4,1,3,3,2,1,12,0,38,1,1,0,1,1,5,0,1,1,2,0,56,1,7,0,
  1,1,15,0,1,3,23,1,9,0,7,1,1,0,7,1,1,0,7,1,1,0,7,1,1,0,7,1,1,0,7,1,1,0,7,1,1,0,7,1,1,0,32,3,47,0,1,1,80,0,26,
  10,1,0,89,10,12,0,214,10,47,0,1,1,1,0,1,10,25,0,9,10,6,3,1,0,5,5,2,0,3,10,1,1,1,1,4,0,86,11,2,0,2,3,2,5,3,11,
  91,5,1,0,4,5,5,0,41,1,3,0,94,2,17,0,27,1,53,0,16,5,208,0,47,5,1,0,88,5,168,0,6582,10,74,0,20941,10,51,0,1165,
  1,67,0,46,1,2,0,269,1,3,0,16,1,10,4,2,1,20,0,47,1,4,3,1,0,10,3,1,0,25,1,7,0,1,3,80,1,2,3,37,0,9,1,2,0,103,1,2,
  0,4,1,1,0,4,1,12,0,11,1,77,0,10,1,1,3,3,1,1,3,4,1,1,3,23,1,5,3,24,0,52,1,12,0,2,3,50,1,17,3,11,0,10,4,6,0,18,
  3,6,1,3,0,1,1,4,0,10,4,28,1,8,3,2,0,23,1,13,3,12,0,29,2,3,0,4,3,47,1,14,3,14,0,1,1,10,4,38,0,41,1,14,3,9,0,3,
  1,1,3,8,1,2,3,2,0,10,4,6,0,27,16,1,17,4,0,48,16,1,17,1,16,3,17,2,16,2,17,5,16,2,17,1,16,1,17,1,16,24,0,5,16,
  11,1,5,3,2,0,3,1,2,3,10,0,6,1,2,0,6,1,2,0,6,1,9,0,7,1,1,0,7,1,145,0,35,1,8,3,1,0,2,3,2,0,10,4,6,0,11172,2,12,
  0,23,2,4,0,49,2,8452,0,366,10,2,0,106,10,38,0,7,1,12,0,5,1,5,0,1,14,1,3,10,14,1,0,13,14,1,0,5,14,1,0,1,14,1,0,
  2,14,1,0,2,14,1,0,10,14,98,1,33,0,363,1,18,0,64,1,2,0,54,1,40,0,12,1,4,0,16,3,1,7,2,0,1,6,1,7,11,0,7,3,12,0,2,
  9,24,0,3,9,1,7,1,0,1,8,1,0,1,7,1,6,26,0,5,1,1,0,135,1,2,0,1,3,7,0,1,8,4,0,1,7,1,0,1,8,1,0,10,4,1,6,1,7,5,0,26,
  1,4,0,1,9,1,0,26,1,11,0,56,5,2,3,31,2,3,0,6,2,2,0,6,2,2,0,6,2,2,0,3,2,28,0,3,3,4,0,12,1,1,0,26,1,1,0,19,1,1,0,
  2,1,1,0,15,1,2,0,14,1,34,0,123,1,69,0,53,1,136,0,1,3,130,0,29,1,3,0,49,1,47,0,31,1,17,0,27,1,53,0,30,1,2,0,36,
  1,4,0,8,1,1,0,5,1,42,0,158,1,2,0,10,4,854,0,6,1,2,0,1,1,1,0,44,1,1,0,2,1,3,0,1,1,2,0,23,1,170,0,22,1,10,0,26,
  1,70,0,56,1,6,0,2,1,64,0,1,1,3,3,1,0,2,3,5,0,4,3,4,1,1,0,3,1,1,0,27,1,4,0,3,3,4,0,1,3,32,0,29,1,131,0,54,1,10,
  0,22,1,10,0,19,1,141,0,73,1,951,0,3,3,53,1,15,3,31,0,10,4,16,0,3,3,45,1,11,3,2,0,1,3,18,0,25,1,7,0,10,4,6,0,3,
  3,36,1,14,3,1,0,10,4,64,0,3,3,48,1,14,3,4,1,11,0,10,4,1190,0,43,1,13,3,8,0,10,4,2358,0,879,1,145,0,99,1,2973,
  0,1071,1,13265,0,569,1,1223,0,69,1,11,0,1,1,46,3,16,0,4,3,13,1,16480,0,1,5,1,11,8547,0,5,3,3,0,22,3,2,0,7,3,
  30,0,4,3,148,0,3,3,443,0,85,1,1,0,71,1,1,0,2,1,2,0,1,1,2,0,2,1,2,0,4,1,1,0,12,1,1,0,1,1,1,0,7,1,1,0,65,1,1,0,
  4,1,2,0,8,1,1,0,7,1,1,0,28,1,1,0,4,1,1,0,5,1,1,0,1,1,3,0,7,1,1,0,340,1,2,0,25,1,1,0,25,1,1,0,31,1,1,0,25,1,1,
  0,31,1,1,0,25,1,1,0,31,1,1,0,25,1,1,0,31,1,1,0,25,1,1,0,8,1,2,0,50,4,5632,0,4,1,1,0,27,1,1,0,2,1,1,0,1,1,2,0,
  1,1,1,0,10,1,1,0,4,1,1,0,1,1,1,0,1,1,6,0,1,1,4,0,1,1,1,0,1,1,1,0,1,1,1,0,3,1,1,0,2,1,1,0,1,1,2,0,1,1,1,0,1,1,
  1,0,1,1,1,0,1,1,1,0,1,1,1,0,2,1,1,0,1,1,2,0,4,1,1,0,7,1,1,0,4,1,1,0,4,1,1,0,1,1,1,0,10,1,1,0,17,1,5,0,3,1,1,0,
  5,1,1,0,17,1,810,0,26,15,1,11,3583,0,42711,10,41,0,4149,10,11,0,222,10,16354,0,542,10,65535,0,65535,0,65535,0,
  65535,0,65535,0,65535,0,65535,0,65535,0,65535,0,65535,0,65535,0,1518,0,1,3,30,0,96,3,128,0,240,3,65535,0,
  65535,0,65042,0,
];

let ZZ_CMAP_: Uint16Array | null = null;

/** Translates characters to character classes (unpacked lazily) */
function zzCMap(): Uint16Array {
  if (ZZ_CMAP_ === null) {
    const map = new Uint16Array(0x110000);
    let i = 0;
    let j = 0;
    while (i < 2836) {
      let count = ZZ_CMAP_PACKED[i++]!;
      const value = ZZ_CMAP_PACKED[i++]!;
      do map[j++] = value;
      while (--count > 0);
    }
    ZZ_CMAP_ = map;
  }
  return ZZ_CMAP_;
}

/** Unpacks run-length encoded (count, value) pairs; trans = decrement each value (as zzUnpackTrans does) */
function unpack(packed: number[], size: number, decrement: boolean): Int32Array {
  const result = new Int32Array(size);
  let i = 0;
  let j = 0;
  while (i < packed.length) {
    let count = packed[i++]!;
    let value = packed[i++]!;
    if (decrement) value--;
    do result[j++] = value;
    while (--count > 0);
  }
  return result;
}

/** Translates DFA states to action switch labels. */
const ZZ_ACTION = unpack([
  1,0,1,1,1,2,1,3,1,4,1,5,1,1,1,6,1,7,1,2,1,1,1,8,1,2,1,0,1,2,1,0,1,4,1,0,2,2,2,0,1,1,1,0,
], 24, false);

/** Translates a state to a row index in the transition table (the Java table is packed as (value) pairs of chars: high/low halves) */
const ZZ_ROWMAP = (() => {
  const packed = [
  0,0,0,18,0,36,0,54,0,72,0,90,0,108,0,126,0,144,0,162,0,180,0,198,0,216,0,234,0,252,0,270,0,288,0,108,0,306,0,
  324,0,342,0,180,0,360,0,378,
  ];
  const result = new Int32Array(24);
  // zzUnpackRowMap: each entry is (high << 16) | low
  for (let i = 0, j = 0; i < packed.length; ) {
    const high = packed[i++]! << 16;
    result[j++] = high | packed[i++]!;
  }
  return result;
})();

/** The transition table of the DFA */
const ZZ_TRANS = unpack([
  1,2,1,3,1,4,1,2,1,5,1,6,3,2,1,7,1,8,1,9,2,2,1,10,1,11,2,12,19,0,3,3,1,13,1,0,1,14,1,0,1,14,1,15,2,0,1,14,1,0,
  1,10,2,0,1,3,1,0,1,3,2,4,1,13,1,0,1,14,1,0,1,14,1,15,2,0,1,14,1,0,1,10,2,0,1,4,1,0,2,3,2,5,2,0,2,16,1,17,2,0,
  1,16,1,0,1,10,2,0,1,5,3,0,1,6,1,0,1,6,3,0,1,15,7,0,1,6,1,0,2,3,1,18,1,5,1,19,3,0,1,18,4,0,1,10,2,0,1,18,3,0,1,
  8,13,0,1,8,3,0,1,9,13,0,1,9,1,0,2,3,1,10,1,13,1,0,1,14,1,0,1,14,1,15,2,0,1,20,1,21,1,10,2,0,1,10,3,0,1,22,11,
  0,1,23,1,0,1,22,3,0,1,12,12,0,2,12,1,0,2,3,2,13,2,0,2,24,1,15,2,0,1,24,1,0,1,10,2,0,1,13,1,0,2,3,1,14,10,0,1,
  3,2,0,1,14,1,0,2,3,1,15,1,13,1,19,3,0,1,15,4,0,1,10,2,0,1,15,3,0,1,16,1,5,12,0,1,16,1,0,2,3,1,17,1,5,1,19,3,0,
  1,17,4,0,1,10,2,0,1,17,3,0,1,19,1,0,1,19,3,0,1,15,7,0,1,19,1,0,2,3,1,20,1,13,4,0,1,15,4,0,1,10,2,0,1,20,3,0,1,
  21,10,0,1,20,2,0,1,21,3,0,1,23,11,0,1,23,1,0,1,23,3,0,1,24,1,13,12,0,1,24,
], 396, true);

/* error codes */
const ZZ_UNKNOWN_ERROR = 0;
const ZZ_NO_MATCH = 1;
const ZZ_PUSHBACK_2BIG = 2;

/* error messages for the codes above */
const ZZ_ERROR_MSG = ["Unkown internal scanner error", "Error: could not match input", "Error: pushback value was too large"];

/** ZZ_ATTRIBUTE[aState] contains the attributes of state aState */
const ZZ_ATTRIBUTE = unpack([
  1,0,1,9,11,1,1,0,1,1,1,0,1,1,1,0,2,1,2,0,1,1,1,0,
], 24, false);

/** This class implements the Word Break rules from the Unicode Text Segmentation algorithm, as specified in Unicode Standard Annex #29. */
export class StandardTokenizerImpl {
  /** This character denotes the end of file */
  static readonly YYEOF = YYEOF;

  /** initial size of the lookahead buffer */
  private ZZ_BUFFERSIZE = 255;

  /** lexical states */
  static readonly YYINITIAL = YYINITIAL;

  /** the input device */
  private zzReader: Reader | null;

  /** the current state of the DFA */
  private zzState = 0;

  /** the current lexical state */
  private zzLexicalState = YYINITIAL;

  /** this buffer contains the current text to be matched and is the source of the yytext() string */
  private zzBuffer = new Uint16Array(this.ZZ_BUFFERSIZE);

  /** the textposition at the last accepting state */
  private zzMarkedPos = 0;

  /** the current text position in the buffer */
  private zzCurrentPos = 0;

  /** startRead marks the beginning of the yytext() string in the buffer */
  private zzStartRead = 0;

  /** endRead marks the last character in the buffer, that has been read from input */
  private zzEndRead = 0;

  /** number of newlines encountered up to the start of the matched text */
  private yyline = 0;

  /** the number of characters up to the start of the matched text */
  private yychar_ = 0;

  /** the number of characters from the last newline up to the start of the matched text */
  private yycolumn = 0;

  /** zzAtBOL == true <=> the scanner is currently at the beginning of a line */
  private zzAtBOL = true;

  /** zzAtEOF == true <=> the scanner is at the EOF */
  private zzAtEOF = false;

  /** denotes if the user-EOF-code has already been executed */
  private zzEOFDone = false;

  /** The number of occupied positions in zzBuffer beyond zzEndRead. When a lead/high surrogate has been read from the input stream into the final zzBuffer position, this will have a value of 1; otherwise, it will have a value of 0. */
  private zzFinalHighSurrogate = 0;

  /** Alphanumeric sequences */
  static readonly WORD_TYPE = 0;

  /** Numbers */
  static readonly NUMERIC_TYPE = 6;

  /** Chars in class \p{Line_Break = Complex_Context} are from South East Asian scripts (Thai, Lao, Myanmar, Khmer, etc.). */
  static readonly SOUTH_EAST_ASIAN_TYPE = 9;

  static readonly IDEOGRAPHIC_TYPE = 10;

  static readonly HIRAGANA_TYPE = 11;

  static readonly KATAKANA_TYPE = 12;

  static readonly HANGUL_TYPE = 13;

  /** Returns the current position. */
  yychar(): number {
    return this.yychar_;
  }

  /** Fills CharTermAttribute with the current token text. */
  getText(t: CharTermAttribute): void {
    t.copyBuffer(this.zzBuffer, this.zzStartRead, this.zzMarkedPos - this.zzStartRead);
  }

  /** Sets the scanner buffer size in chars */
  setBufferSize(numChars: number): void {
    this.ZZ_BUFFERSIZE = numChars;
    const newZzBuffer = new Uint16Array(this.ZZ_BUFFERSIZE);
    newZzBuffer.set(this.zzBuffer.subarray(0, Math.min(this.zzBuffer.length, this.ZZ_BUFFERSIZE)));
    this.zzBuffer = newZzBuffer;
  }

  /** Creates a new scanner */
  constructor(input: Reader) {
    this.zzReader = input;
  }

  /** Refills the input buffer. @returns false, iff there was new input. */
  private zzRefill(): boolean {
    /* first: make room (if you can) */
    if (this.zzStartRead > 0) {
      this.zzEndRead += this.zzFinalHighSurrogate;
      this.zzFinalHighSurrogate = 0;
      this.zzBuffer.copyWithin(0, this.zzStartRead, this.zzEndRead);
      /* translate stored positions */
      this.zzEndRead -= this.zzStartRead;
      this.zzCurrentPos -= this.zzStartRead;
      this.zzMarkedPos -= this.zzStartRead;
      this.zzStartRead = 0;
    }

    /* fill the buffer with new input */
    const requested = this.zzBuffer.length - this.zzEndRead - this.zzFinalHighSurrogate;
    let totalRead = 0;
    while (totalRead < requested) {
      const numRead = this.zzReader!.read(this.zzBuffer, this.zzEndRead + totalRead, requested - totalRead);
      if (numRead === -1) break;
      totalRead += numRead;
    }

    if (totalRead > 0) {
      this.zzEndRead += totalRead;
      if (totalRead === requested) {
        // possibly more input available
        if (Character.isHighSurrogate(this.zzBuffer[this.zzEndRead - 1]!)) {
          --this.zzEndRead;
          this.zzFinalHighSurrogate = 1;
          if (totalRead === 1) return true;
        }
      }
      return false;
    }

    // totalRead = 0: End of stream
    return true;
  }

  /** Closes the input stream. */
  yyclose(): void {
    this.zzAtEOF = true; /* indicate end of file */
    this.zzEndRead = this.zzStartRead; /* invalidate buffer */
    if (this.zzReader !== null) this.zzReader.close();
  }

  /** Resets the scanner to read from a new input stream. Does not close the old reader. Lexical state is set to YYINITIAL. */
  yyreset(reader: Reader): void {
    this.zzReader = reader;
    this.zzAtBOL = true;
    this.zzAtEOF = false;
    this.zzEOFDone = false;
    this.zzEndRead = this.zzStartRead = 0;
    this.zzCurrentPos = this.zzMarkedPos = 0;
    this.zzFinalHighSurrogate = 0;
    this.yyline = this.yychar_ = this.yycolumn = 0;
    this.zzLexicalState = YYINITIAL;
    if (this.zzBuffer.length > this.ZZ_BUFFERSIZE) this.zzBuffer = new Uint16Array(this.ZZ_BUFFERSIZE);
  }

  /** Returns the current lexical state. */
  yystate(): number {
    return this.zzLexicalState;
  }

  /** Enters a new lexical state */
  yybegin(newState: number): void {
    this.zzLexicalState = newState;
  }

  /** Returns the text matched by the current regular expression. */
  yytext(): string {
    return String.fromCharCode(...this.zzBuffer.subarray(this.zzStartRead, this.zzMarkedPos));
  }

  /** Returns the character at position pos from the matched text. */
  yycharat(pos: number): number {
    return this.zzBuffer[this.zzStartRead + pos]!;
  }

  /** Returns the length of the matched text region. */
  yylength(): number {
    return this.zzMarkedPos - this.zzStartRead;
  }

  /** Reports an error that occured while scanning. */
  private zzScanError(errorCode: number): never {
    const message = ZZ_ERROR_MSG[errorCode] ?? ZZ_ERROR_MSG[ZZ_UNKNOWN_ERROR]!;
    throw new Error(message);
  }

  /** Pushes the specified amount of characters back into the input stream. */
  yypushback(number: number): void {
    if (number > this.yylength()) this.zzScanError(ZZ_PUSHBACK_2BIG);
    this.zzMarkedPos -= number;
  }

  /** Resumes scanning until the next regular expression is matched, the end of input is encountered or an I/O-Error occurs. @returns the next token */
  getNextToken(): number {
    let zzInput = 0;
    let zzAction: number;

    // cached fields:
    let zzCurrentPosL: number;
    let zzMarkedPosL: number;
    let zzEndReadL = this.zzEndRead;
    let zzBufferL = this.zzBuffer;
    const zzCMapL = zzCMap();

    const zzTransL = ZZ_TRANS;
    const zzRowMapL = ZZ_ROWMAP;
    const zzAttrL = ZZ_ATTRIBUTE;

    while (true) {
      zzMarkedPosL = this.zzMarkedPos;

      this.yychar_ += zzMarkedPosL - this.zzStartRead;

      zzAction = -1;

      zzCurrentPosL = this.zzCurrentPos = this.zzStartRead = zzMarkedPosL;

      this.zzState = ZZ_LEXSTATE[this.zzLexicalState]!;

      // set up zzAction for empty match case:
      let zzAttributes = zzAttrL[this.zzState]!;
      if ((zzAttributes & 1) === 1) {
        zzAction = this.zzState;
      }

      zzForAction: {
        while (true) {
          if (zzCurrentPosL < zzEndReadL) {
            zzInput = Character.codePointAt(zzBufferL, zzCurrentPosL, zzEndReadL);
            zzCurrentPosL += Character.charCount(zzInput);
          } else if (this.zzAtEOF) {
            zzInput = YYEOF;
            break zzForAction;
          } else {
            // store back cached positions
            this.zzCurrentPos = zzCurrentPosL;
            this.zzMarkedPos = zzMarkedPosL;
            const eof = this.zzRefill();
            // get translated positions and possibly new buffer
            zzCurrentPosL = this.zzCurrentPos;
            zzMarkedPosL = this.zzMarkedPos;
            zzBufferL = this.zzBuffer;
            zzEndReadL = this.zzEndRead;
            if (eof) {
              zzInput = YYEOF;
              break zzForAction;
            } else {
              zzInput = Character.codePointAt(zzBufferL, zzCurrentPosL, zzEndReadL);
              zzCurrentPosL += Character.charCount(zzInput);
            }
          }
          const zzNext = zzTransL[zzRowMapL[this.zzState]! + zzCMapL[zzInput]!]!;
          if (zzNext === -1) break zzForAction;
          this.zzState = zzNext;

          zzAttributes = zzAttrL[this.zzState]!;
          if ((zzAttributes & 1) === 1) {
            zzAction = this.zzState;
            zzMarkedPosL = zzCurrentPosL;
            if ((zzAttributes & 8) === 8) break zzForAction;
          }
        }
      }

      // store back cached position
      this.zzMarkedPos = zzMarkedPosL;

      switch (zzAction < 0 ? zzAction : ZZ_ACTION[zzAction]) {
        case 1: {
          /* Break so we don't hit fall-through warning: */
          break; /* Not numeric, word, ideographic, hiragana, or SE Asian -- ignore it. */
        }
        case 2: {
          return StandardTokenizerImpl.WORD_TYPE;
        }
        case 3: {
          return StandardTokenizerImpl.HANGUL_TYPE;
        }
        case 4: {
          return StandardTokenizerImpl.NUMERIC_TYPE;
        }
        case 5: {
          return StandardTokenizerImpl.KATAKANA_TYPE;
        }
        case 6: {
          return StandardTokenizerImpl.IDEOGRAPHIC_TYPE;
        }
        case 7: {
          return StandardTokenizerImpl.HIRAGANA_TYPE;
        }
        case 8: {
          return StandardTokenizerImpl.SOUTH_EAST_ASIAN_TYPE;
        }
        default:
          if (zzInput === YYEOF && this.zzStartRead === this.zzCurrentPos) {
            this.zzAtEOF = true;
            return YYEOF;
          } else {
            this.zzScanError(ZZ_NO_MATCH);
          }
      }
    }
  }
}
