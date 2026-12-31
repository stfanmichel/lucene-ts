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

// Port of org.apache.lucene.queryparser.classic.QueryParserTokenManager (Lucene 5.2.1, JavaCC generated).
// Deviations: machine-translated from the generated Java: `long` bit masks are bigint (unsigned 64-bit), char is a number (UTF-16 code unit);
// the three lexical states (Boost, Range, DEFAULT) and their NFAs are unchanged.

import { IOException } from "../../errors.js";
import type { CharStream } from "./CharStream.js";
import { QueryParserConstants } from "./QueryParserConstants.js";
import { Token } from "./Token.js";
import { TokenMgrError } from "./TokenMgrError.js";

const jjbitVec0: bigint[] = [0x1n, 0x0n, 0x0n, 0x0n];
const jjbitVec1: bigint[] = [0xfffffffffffffffen, 0xffffffffffffffffn, 0xffffffffffffffffn, 0xffffffffffffffffn];
const jjbitVec3: bigint[] = [0x0n, 0x0n, 0xffffffffffffffffn, 0xffffffffffffffffn];
const jjbitVec4: bigint[] = [0xfffefffffffffffen, 0xffffffffffffffffn, 0xffffffffffffffffn, 0xffffffffffffffffn];

const jjnextStates: number[] = [37, 39, 40, 17, 18, 20, 42, 45, 31, 46, 43, 22, 23, 25, 26, 24, 25, 26, 45, 31, 46, 44, 47, 35, 22, 28, 29, 27, 27, 30, 30, 0, 1, 2, 4, 5,];

function jjCanMove_0(hiByte: number, i1: number, i2: number, l1: bigint, l2: bigint): boolean
{
   switch(hiByte)
   {
      case 48:
         return ((jjbitVec0[i2]! & l2) !== 0n);
      default:
         return false;
   }
}
function jjCanMove_1(hiByte: number, i1: number, i2: number, l1: bigint, l2: bigint): boolean
{
   switch(hiByte)
   {
      case 0:
         return ((jjbitVec3[i2]! & l2) !== 0n);
      default:
         if ((jjbitVec1[i1]! & l1) !== 0n)
            return true;
         return false;
   }
}
function jjCanMove_2(hiByte: number, i1: number, i2: number, l1: bigint, l2: bigint): boolean
{
   switch(hiByte)
   {
      case 0:
         return ((jjbitVec3[i2]! & l2) !== 0n);
      case 48:
         return ((jjbitVec1[i2]! & l2) !== 0n);
      default:
         if ((jjbitVec4[i1]! & l1) !== 0n)
            return true;
         return false;
   }
}




/** Token literal values. */
const jjstrLiteralImages: (string | null)[] = [
  "", null, null, null, null, null, null, null, null, null, null, "+", "-", null, "(", ")", ":", "*", "^", null, null, null, null, null, null,
  "[", "{", null, "TO", "]", "}", null, null,
];

/** Lexer state names. */
export const lexStateNames: readonly string[] = ["Boost", "Range", "DEFAULT"];

/** Lex State array. */
const jjnewLexState: number[] = [
  -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 0, -1, -1, -1, -1, -1, -1, 1, 1, 2, -1, 2, 2, -1, -1,
];
const jjtoToken: bigint[] = [0x1ffffff01n];
const jjtoSkip: bigint[] = [0x80n];

/** Token Manager. */
export class QueryParserTokenManager {
  /** Constructor. */
  constructor(stream: CharStream, lexState?: number) {
    this.input_stream = stream;
    if (lexState !== undefined) this.SwitchTo(lexState);
  }

  /** Reinitialise parser. */
  ReInit(stream: CharStream, lexState?: number): void {
    this.jjmatchedPos = this.jjnewStateCnt = 0;
    this.curLexState = this.defaultLexState;
    this.input_stream = stream;
    this.ReInitRounds();
    if (lexState !== undefined) this.SwitchTo(lexState);
  }

  private ReInitRounds(): void {
    this.jjround = 0x80000001 | 0;
    for (let i = 49; i-- > 0; ) this.jjrounds[i] = 0x80000000 | 0;
  }

  /** Switch to specified lex state. */
  SwitchTo(lexState: number): void {
    if (lexState >= 3 || lexState < 0) {
      throw new TokenMgrError("Error: Ignoring invalid lexical state : " + lexState + ". State unchanged.", TokenMgrError.INVALID_LEXICAL_STATE);
    } else this.curLexState = lexState;
  }

  protected jjFillToken(): Token {
    const im = jjstrLiteralImages[this.jjmatchedKind]!;
    const curTokenImage = im === null || im === undefined ? this.input_stream.GetImage() : im;
    const beginLine = this.input_stream.getBeginLine();
    const beginColumn = this.input_stream.getBeginColumn();
    const endLine = this.input_stream.getEndLine();
    const endColumn = this.input_stream.getEndColumn();
    const t = Token.newToken(this.jjmatchedKind, curTokenImage);

    t.beginLine = beginLine;
    t.endLine = endLine;
    t.beginColumn = beginColumn;
    t.endColumn = endColumn;

    return t;
  }

  protected input_stream: CharStream;
  private readonly jjrounds = new Int32Array(49);
  private readonly jjstateSet = new Int32Array(98);
  protected curChar = 0;

  curLexState = 2;
  defaultLexState = 2;
  jjnewStateCnt = 0;
  jjround = 0;
  jjmatchedPos = 0;
  jjmatchedKind = 0;

  /** Get the next Token. */
  getNextToken(): Token {
    let matchedToken: Token;
    let curPos = 0;

    EOFLoop: for (;;) {
      try {
        this.curChar = this.input_stream.BeginToken();
      } catch (e) {
        if (!(e instanceof IOException)) throw e;
        this.jjmatchedKind = 0;
        matchedToken = this.jjFillToken();
        return matchedToken;
      }

      switch (this.curLexState) {
        case 0:
          this.jjmatchedKind = 0x7fffffff;
          this.jjmatchedPos = 0;
          curPos = this.jjMoveStringLiteralDfa0_0();
          break;
        case 1:
          this.jjmatchedKind = 0x7fffffff;
          this.jjmatchedPos = 0;
          curPos = this.jjMoveStringLiteralDfa0_1();
          break;
        case 2:
          this.jjmatchedKind = 0x7fffffff;
          this.jjmatchedPos = 0;
          curPos = this.jjMoveStringLiteralDfa0_2();
          break;
      }
      if (this.jjmatchedKind !== 0x7fffffff) {
        if (this.jjmatchedPos + 1 < curPos) this.input_stream.backup(curPos - this.jjmatchedPos - 1);
        if ((jjtoToken[this.jjmatchedKind >> 6]! & (1n << BigInt(this.jjmatchedKind & 63))) !== 0n) {
          matchedToken = this.jjFillToken();
          if (jjnewLexState[this.jjmatchedKind] !== -1) this.curLexState = jjnewLexState[this.jjmatchedKind]!;
          return matchedToken;
        } else {
          if (jjnewLexState[this.jjmatchedKind] !== -1) this.curLexState = jjnewLexState[this.jjmatchedKind]!;
          continue EOFLoop;
        }
      }
      let error_line = this.input_stream.getEndLine();
      let error_column = this.input_stream.getEndColumn();
      let error_after: string | null = null;
      let EOFSeen = false;
      try {
        this.input_stream.readChar();
        this.input_stream.backup(1);
      } catch (e1) {
        if (!(e1 instanceof IOException)) throw e1;
        EOFSeen = true;
        error_after = curPos <= 1 ? "" : this.input_stream.GetImage();
        if (this.curChar === 10 || this.curChar === 13) {
          error_line++;
          error_column = 0;
        } else error_column++;
      }
      if (!EOFSeen) {
        this.input_stream.backup(1);
        error_after = curPos <= 1 ? "" : this.input_stream.GetImage();
      }
      throw new TokenMgrError(EOFSeen, this.curLexState, error_line, error_column, error_after!, this.curChar, TokenMgrError.LEXICAL_ERROR);
    }
  }

  private jjCheckNAdd(state: number): void {
    if (this.jjrounds[state] !== this.jjround) {
      this.jjstateSet[this.jjnewStateCnt++] = state;
      this.jjrounds[state] = this.jjround;
    }
  }

  private jjAddStates(start: number, end: number): void {
    do {
      this.jjstateSet[this.jjnewStateCnt++] = jjnextStates[start]!;
    } while (start++ !== end);
  }

  private jjCheckNAddTwoStates(state1: number, state2: number): void {
    this.jjCheckNAdd(state1);
    this.jjCheckNAdd(state2);
  }

  private jjCheckNAddStates(start: number, end: number): void {
    do {
      this.jjCheckNAdd(jjnextStates[start]!);
    } while (start++ !== end);
  }

  private jjStopStringLiteralDfa_2(pos: number, active0: bigint): number {
     switch (pos)
     {
        default:
           return -1;
     }
  }
  private jjStartNfa_2(pos: number, active0: bigint): number {
     return this.jjMoveNfa_2(this.jjStopStringLiteralDfa_2(pos, active0), pos + 1);
  }
  private jjStopAtPos(pos: number, kind: number): number {
     this.jjmatchedKind = kind;
     this.jjmatchedPos = pos;
     return pos + 1;
  }
  private jjMoveStringLiteralDfa0_2(): number {
     switch(this.curChar)
     {
        case 40:
           return this.jjStopAtPos(0, 14);
        case 41:
           return this.jjStopAtPos(0, 15);
        case 42:
           return this.jjStartNfaWithStates_2(0, 17, 49);
        case 43:
           return this.jjStartNfaWithStates_2(0, 11, 15);
        case 45:
           return this.jjStartNfaWithStates_2(0, 12, 15);
        case 58:
           return this.jjStopAtPos(0, 16);
        case 91:
           return this.jjStopAtPos(0, 25);
        case 94:
           return this.jjStopAtPos(0, 18);
        case 123:
           return this.jjStopAtPos(0, 26);
        default:
           return this.jjMoveNfa_2(0, 0);
     }
  }
  private jjStartNfaWithStates_2(pos: number, kind: number, state: number): number {
     this.jjmatchedKind = kind;
     this.jjmatchedPos = pos;
     try {
        this.curChar = this.input_stream.readChar();
      } catch (e) {
        if (e instanceof IOException) return pos + 1;
        throw e;
      }
     return this.jjMoveNfa_2(state, pos + 1);
  }
  private jjMoveNfa_2(startState: number, curPos: number): number {
     let startsAt = 0;
     this.jjnewStateCnt = 49;
     let i = 1;
     this.jjstateSet[0] = startState;
     let kind = 0x7fffffff;
     for (;;)
     {
        if (++this.jjround === 0x7fffffff)
           this.ReInitRounds();
        if (this.curChar < 64)
        {
           const l = 1n << BigInt(this.curChar);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 case 49:
                 case 33:
                    if ((0xfbff7cf8ffffd9ffn & l) === 0n)
                       break;
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 0:
                    if ((0xfbff54f8ffffd9ffn & l) !== 0n)
                    {
                       if (kind > 23)
                          kind = 23;
                       this.jjCheckNAddTwoStates(33, 34);
                    }
                    else if ((0x100002600n & l) !== 0n)
                    {
                       if (kind > 7)
                          kind = 7;
                    }
                    else if ((0x280200000000n & l) !== 0n)
                       this.jjstateSet[this.jjnewStateCnt++] = 15;
                    else if (this.curChar === 47)
                       this.jjCheckNAddStates(0, 2);
                    else if (this.curChar === 34)
                       this.jjCheckNAddStates(3, 5);
                    if ((0x7bff50f8ffffd9ffn & l) !== 0n)
                    {
                       if (kind > 20)
                          kind = 20;
                       this.jjCheckNAddStates(6, 10);
                    }
                    else if (this.curChar === 42)
                    {
                       if (kind > 22)
                          kind = 22;
                    }
                    else if (this.curChar === 33)
                    {
                       if (kind > 10)
                          kind = 10;
                    }
                    if (this.curChar === 38)
                       this.jjstateSet[this.jjnewStateCnt++] = 4;
                    break;
                 case 4:
                    if (this.curChar === 38 && kind > 8)
                       kind = 8;
                    break;
                 case 5:
                    if (this.curChar === 38)
                       this.jjstateSet[this.jjnewStateCnt++] = 4;
                    break;
                 case 13:
                    if (this.curChar === 33 && kind > 10)
                       kind = 10;
                    break;
                 case 14:
                    if ((0x280200000000n & l) !== 0n)
                       this.jjstateSet[this.jjnewStateCnt++] = 15;
                    break;
                 case 15:
                    if ((0x100002600n & l) !== 0n && kind > 13)
                       kind = 13;
                    break;
                 case 16:
                    if (this.curChar === 34)
                       this.jjCheckNAddStates(3, 5);
                    break;
                 case 17:
                    if ((0xfffffffbffffffffn & l) !== 0n)
                       this.jjCheckNAddStates(3, 5);
                    break;
                 case 19:
                    this.jjCheckNAddStates(3, 5);
                    break;
                 case 20:
                    if (this.curChar === 34 && kind > 19)
                       kind = 19;
                    break;
                 case 22:
                    if ((0x3ff000000000000n & l) === 0n)
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddStates(11, 14);
                    break;
                 case 23:
                    if (this.curChar === 46)
                       this.jjCheckNAdd(24);
                    break;
                 case 24:
                    if ((0x3ff000000000000n & l) === 0n)
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddStates(15, 17);
                    break;
                 case 25:
                    if ((0x7bff78f8ffffd9ffn & l) === 0n)
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(25, 26);
                    break;
                 case 27:
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(25, 26);
                    break;
                 case 28:
                    if ((0x7bff78f8ffffd9ffn & l) === 0n)
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(28, 29);
                    break;
                 case 30:
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(28, 29);
                    break;
                 case 31:
                    if (this.curChar === 42 && kind > 22)
                       kind = 22;
                    break;
                 case 32:
                    if ((0xfbff54f8ffffd9ffn & l) === 0n)
                       break;
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 35:
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 36:
                 case 38:
                    if (this.curChar === 47)
                       this.jjCheckNAddStates(0, 2);
                    break;
                 case 37:
                    if ((0xffff7fffffffffffn & l) !== 0n)
                       this.jjCheckNAddStates(0, 2);
                    break;
                 case 40:
                    if (this.curChar === 47 && kind > 24)
                       kind = 24;
                    break;
                 case 41:
                    if ((0x7bff50f8ffffd9ffn & l) === 0n)
                       break;
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddStates(6, 10);
                    break;
                 case 42:
                    if ((0x7bff78f8ffffd9ffn & l) === 0n)
                       break;
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddTwoStates(42, 43);
                    break;
                 case 44:
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddTwoStates(42, 43);
                    break;
                 case 45:
                    if ((0x7bff78f8ffffd9ffn & l) !== 0n)
                       this.jjCheckNAddStates(18, 20);
                    break;
                 case 47:
                    this.jjCheckNAddStates(18, 20);
                    break;
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        else if (this.curChar < 128)
        {
           const l = 1n << BigInt(this.curChar & 63);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 case 49:
                    if ((0x97ffffff87ffffffn & l) !== 0n)
                    {
                       if (kind > 23)
                          kind = 23;
                       this.jjCheckNAddTwoStates(33, 34);
                    }
                    else if (this.curChar === 92)
                       this.jjCheckNAddTwoStates(35, 35);
                    break;
                 case 0:
                    if ((0x97ffffff87ffffffn & l) !== 0n)
                    {
                       if (kind > 20)
                          kind = 20;
                       this.jjCheckNAddStates(6, 10);
                    }
                    else if (this.curChar === 92)
                       this.jjCheckNAddStates(21, 23);
                    else if (this.curChar === 126)
                    {
                       if (kind > 21)
                          kind = 21;
                       this.jjCheckNAddStates(24, 26);
                    }
                    if ((0x97ffffff87ffffffn & l) !== 0n)
                    {
                       if (kind > 23)
                          kind = 23;
                       this.jjCheckNAddTwoStates(33, 34);
                    }
                    if (this.curChar === 78)
                       this.jjstateSet[this.jjnewStateCnt++] = 11;
                    else if (this.curChar === 124)
                       this.jjstateSet[this.jjnewStateCnt++] = 8;
                    else if (this.curChar === 79)
                       this.jjstateSet[this.jjnewStateCnt++] = 6;
                    else if (this.curChar === 65)
                       this.jjstateSet[this.jjnewStateCnt++] = 2;
                    break;
                 case 1:
                    if (this.curChar === 68 && kind > 8)
                       kind = 8;
                    break;
                 case 2:
                    if (this.curChar === 78)
                       this.jjstateSet[this.jjnewStateCnt++] = 1;
                    break;
                 case 3:
                    if (this.curChar === 65)
                       this.jjstateSet[this.jjnewStateCnt++] = 2;
                    break;
                 case 6:
                    if (this.curChar === 82 && kind > 9)
                       kind = 9;
                    break;
                 case 7:
                    if (this.curChar === 79)
                       this.jjstateSet[this.jjnewStateCnt++] = 6;
                    break;
                 case 8:
                    if (this.curChar === 124 && kind > 9)
                       kind = 9;
                    break;
                 case 9:
                    if (this.curChar === 124)
                       this.jjstateSet[this.jjnewStateCnt++] = 8;
                    break;
                 case 10:
                    if (this.curChar === 84 && kind > 10)
                       kind = 10;
                    break;
                 case 11:
                    if (this.curChar === 79)
                       this.jjstateSet[this.jjnewStateCnt++] = 10;
                    break;
                 case 12:
                    if (this.curChar === 78)
                       this.jjstateSet[this.jjnewStateCnt++] = 11;
                    break;
                 case 17:
                    if ((0xffffffffefffffffn & l) !== 0n)
                       this.jjCheckNAddStates(3, 5);
                    break;
                 case 18:
                    if (this.curChar === 92)
                       this.jjstateSet[this.jjnewStateCnt++] = 19;
                    break;
                 case 19:
                    this.jjCheckNAddStates(3, 5);
                    break;
                 case 21:
                    if (this.curChar !== 126)
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddStates(24, 26);
                    break;
                 case 25:
                    if ((0x97ffffff87ffffffn & l) === 0n)
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(25, 26);
                    break;
                 case 26:
                    if (this.curChar === 92)
                       this.jjAddStates(27, 28);
                    break;
                 case 27:
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(25, 26);
                    break;
                 case 28:
                    if ((0x97ffffff87ffffffn & l) === 0n)
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(28, 29);
                    break;
                 case 29:
                    if (this.curChar === 92)
                       this.jjAddStates(29, 30);
                    break;
                 case 30:
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(28, 29);
                    break;
                 case 32:
                    if ((0x97ffffff87ffffffn & l) === 0n)
                       break;
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 33:
                    if ((0x97ffffff87ffffffn & l) === 0n)
                       break;
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 34:
                    if (this.curChar === 92)
                       this.jjCheckNAddTwoStates(35, 35);
                    break;
                 case 35:
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 37:
                    this.jjAddStates(0, 2);
                    break;
                 case 39:
                    if (this.curChar === 92)
                       this.jjstateSet[this.jjnewStateCnt++] = 38;
                    break;
                 case 41:
                    if ((0x97ffffff87ffffffn & l) === 0n)
                       break;
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddStates(6, 10);
                    break;
                 case 42:
                    if ((0x97ffffff87ffffffn & l) === 0n)
                       break;
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddTwoStates(42, 43);
                    break;
                 case 43:
                    if (this.curChar === 92)
                       this.jjCheckNAddTwoStates(44, 44);
                    break;
                 case 44:
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddTwoStates(42, 43);
                    break;
                 case 45:
                    if ((0x97ffffff87ffffffn & l) !== 0n)
                       this.jjCheckNAddStates(18, 20);
                    break;
                 case 46:
                    if (this.curChar === 92)
                       this.jjCheckNAddTwoStates(47, 47);
                    break;
                 case 47:
                    this.jjCheckNAddStates(18, 20);
                    break;
                 case 48:
                    if (this.curChar === 92)
                       this.jjCheckNAddStates(21, 23);
                    break;
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        else
        {
           const hiByte = this.curChar >> 8;
           const i1 = hiByte >> 6;
           const l1 = 1n << BigInt(hiByte & 63);
           const i2 = (this.curChar & 0xff) >> 6;
           const l2 = 1n << BigInt(this.curChar & 63);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 case 49:
                 case 33:
                    if (!jjCanMove_2(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 0:
                    if (jjCanMove_0(hiByte, i1, i2, l1, l2))
                    {
                       if (kind > 7)
                          kind = 7;
                    }
                    if (jjCanMove_2(hiByte, i1, i2, l1, l2))
                    {
                       if (kind > 23)
                          kind = 23;
                       this.jjCheckNAddTwoStates(33, 34);
                    }
                    if (jjCanMove_2(hiByte, i1, i2, l1, l2))
                    {
                       if (kind > 20)
                          kind = 20;
                       this.jjCheckNAddStates(6, 10);
                    }
                    break;
                 case 15:
                    if (jjCanMove_0(hiByte, i1, i2, l1, l2) && kind > 13)
                       kind = 13;
                    break;
                 case 17:
                 case 19:
                    if (jjCanMove_1(hiByte, i1, i2, l1, l2))
                       this.jjCheckNAddStates(3, 5);
                    break;
                 case 25:
                    if (!jjCanMove_2(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(25, 26);
                    break;
                 case 27:
                    if (!jjCanMove_1(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(25, 26);
                    break;
                 case 28:
                    if (!jjCanMove_2(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(28, 29);
                    break;
                 case 30:
                    if (!jjCanMove_1(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 21)
                       kind = 21;
                    this.jjCheckNAddTwoStates(28, 29);
                    break;
                 case 32:
                    if (!jjCanMove_2(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 35:
                    if (!jjCanMove_1(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 23)
                       kind = 23;
                    this.jjCheckNAddTwoStates(33, 34);
                    break;
                 case 37:
                    if (jjCanMove_1(hiByte, i1, i2, l1, l2))
                       this.jjAddStates(0, 2);
                    break;
                 case 41:
                    if (!jjCanMove_2(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddStates(6, 10);
                    break;
                 case 42:
                    if (!jjCanMove_2(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddTwoStates(42, 43);
                    break;
                 case 44:
                    if (!jjCanMove_1(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 20)
                       kind = 20;
                    this.jjCheckNAddTwoStates(42, 43);
                    break;
                 case 45:
                    if (jjCanMove_2(hiByte, i1, i2, l1, l2))
                       this.jjCheckNAddStates(18, 20);
                    break;
                 case 47:
                    if (jjCanMove_1(hiByte, i1, i2, l1, l2))
                       this.jjCheckNAddStates(18, 20);
                    break;
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        if (kind !== 0x7fffffff)
        {
           this.jjmatchedKind = kind;
           this.jjmatchedPos = curPos;
           kind = 0x7fffffff;
        }
        ++curPos;
        if ((i = this.jjnewStateCnt) === (startsAt = 49 - (this.jjnewStateCnt = startsAt)))
           return curPos;
        try {
        this.curChar = this.input_stream.readChar();
      } catch (e) {
        if (e instanceof IOException) return curPos;
        throw e;
      }
     }
  }
  private jjMoveStringLiteralDfa0_0(): number {
     return this.jjMoveNfa_0(0, 0);
  }
  private jjMoveNfa_0(startState: number, curPos: number): number {
     let startsAt = 0;
     this.jjnewStateCnt = 3;
     let i = 1;
     this.jjstateSet[0] = startState;
     let kind = 0x7fffffff;
     for (;;)
     {
        if (++this.jjround === 0x7fffffff)
           this.ReInitRounds();
        if (this.curChar < 64)
        {
           const l = 1n << BigInt(this.curChar);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 case 0:
                    if ((0x3ff000000000000n & l) === 0n)
                       break;
                    if (kind > 27)
                       kind = 27;
                    this.jjAddStates(31, 32);
                    break;
                 case 1:
                    if (this.curChar === 46)
                       this.jjCheckNAdd(2);
                    break;
                 case 2:
                    if ((0x3ff000000000000n & l) === 0n)
                       break;
                    if (kind > 27)
                       kind = 27;
                    this.jjCheckNAdd(2);
                    break;
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        else if (this.curChar < 128)
        {
           const l = 1n << BigInt(this.curChar & 63);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        else
        {
           const hiByte = this.curChar >> 8;
           const i1 = hiByte >> 6;
           const l1 = 1n << BigInt(hiByte & 63);
           const i2 = (this.curChar & 0xff) >> 6;
           const l2 = 1n << BigInt(this.curChar & 63);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        if (kind !== 0x7fffffff)
        {
           this.jjmatchedKind = kind;
           this.jjmatchedPos = curPos;
           kind = 0x7fffffff;
        }
        ++curPos;
        if ((i = this.jjnewStateCnt) === (startsAt = 3 - (this.jjnewStateCnt = startsAt)))
           return curPos;
        try {
        this.curChar = this.input_stream.readChar();
      } catch (e) {
        if (e instanceof IOException) return curPos;
        throw e;
      }
     }
  }
  private jjStopStringLiteralDfa_1(pos: number, active0: bigint): number {
     switch (pos)
     {
        case 0:
           if ((active0 & 0x10000000n) !== 0n)
           {
              this.jjmatchedKind = 32;
              return 6;
           }
           return -1;
        default:
           return -1;
     }
  }
  private jjStartNfa_1(pos: number, active0: bigint): number {
     return this.jjMoveNfa_1(this.jjStopStringLiteralDfa_1(pos, active0), pos + 1);
  }
  private jjMoveStringLiteralDfa0_1(): number {
     switch(this.curChar)
     {
        case 84:
           return this.jjMoveStringLiteralDfa1_1(0x10000000n);
        case 93:
           return this.jjStopAtPos(0, 29);
        case 125:
           return this.jjStopAtPos(0, 30);
        default:
           return this.jjMoveNfa_1(0, 0);
     }
  }
  private jjMoveStringLiteralDfa1_1(active0: bigint): number {
     try {
        this.curChar = this.input_stream.readChar();
      } catch (e) {
        if (e instanceof IOException) {
          this.jjStopStringLiteralDfa_1(0, active0);
          return 1;
        }
        throw e;
      }
     switch(this.curChar)
     {
        case 79:
           if ((active0 & 0x10000000n) !== 0n)
              return this.jjStartNfaWithStates_1(1, 28, 6);
           break;
        default:
           break;
     }
     return this.jjStartNfa_1(0, active0);
  }
  private jjStartNfaWithStates_1(pos: number, kind: number, state: number): number {
     this.jjmatchedKind = kind;
     this.jjmatchedPos = pos;
     try {
        this.curChar = this.input_stream.readChar();
      } catch (e) {
        if (e instanceof IOException) return pos + 1;
        throw e;
      }
     return this.jjMoveNfa_1(state, pos + 1);
  }
  private jjMoveNfa_1(startState: number, curPos: number): number {
     let startsAt = 0;
     this.jjnewStateCnt = 7;
     let i = 1;
     this.jjstateSet[0] = startState;
     let kind = 0x7fffffff;
     for (;;)
     {
        if (++this.jjround === 0x7fffffff)
           this.ReInitRounds();
        if (this.curChar < 64)
        {
           const l = 1n << BigInt(this.curChar);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 case 0:
                    if ((0xfffffffeffffffffn & l) !== 0n)
                    {
                       if (kind > 32)
                          kind = 32;
                       this.jjCheckNAdd(6);
                    }
                    if ((0x100002600n & l) !== 0n)
                    {
                       if (kind > 7)
                          kind = 7;
                    }
                    else if (this.curChar === 34)
                       this.jjCheckNAddTwoStates(2, 4);
                    break;
                 case 1:
                    if (this.curChar === 34)
                       this.jjCheckNAddTwoStates(2, 4);
                    break;
                 case 2:
                    if ((0xfffffffbffffffffn & l) !== 0n)
                       this.jjCheckNAddStates(33, 35);
                    break;
                 case 3:
                    if (this.curChar === 34)
                       this.jjCheckNAddStates(33, 35);
                    break;
                 case 5:
                    if (this.curChar === 34 && kind > 31)
                       kind = 31;
                    break;
                 case 6:
                    if ((0xfffffffeffffffffn & l) === 0n)
                       break;
                    if (kind > 32)
                       kind = 32;
                    this.jjCheckNAdd(6);
                    break;
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        else if (this.curChar < 128)
        {
           const l = 1n << BigInt(this.curChar & 63);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 case 0:
                 case 6:
                    if ((0xdfffffffdfffffffn & l) === 0n)
                       break;
                    if (kind > 32)
                       kind = 32;
                    this.jjCheckNAdd(6);
                    break;
                 case 2:
                    this.jjAddStates(33, 35);
                    break;
                 case 4:
                    if (this.curChar === 92)
                       this.jjstateSet[this.jjnewStateCnt++] = 3;
                    break;
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        else
        {
           const hiByte = this.curChar >> 8;
           const i1 = hiByte >> 6;
           const l1 = 1n << BigInt(hiByte & 63);
           const i2 = (this.curChar & 0xff) >> 6;
           const l2 = 1n << BigInt(this.curChar & 63);
           do
           {
              switch(this.jjstateSet[--i])
              {
                 case 0:
                    if (jjCanMove_0(hiByte, i1, i2, l1, l2))
                    {
                       if (kind > 7)
                          kind = 7;
                    }
                    if (jjCanMove_1(hiByte, i1, i2, l1, l2))
                    {
                       if (kind > 32)
                          kind = 32;
                       this.jjCheckNAdd(6);
                    }
                    break;
                 case 2:
                    if (jjCanMove_1(hiByte, i1, i2, l1, l2))
                       this.jjAddStates(33, 35);
                    break;
                 case 6:
                    if (!jjCanMove_1(hiByte, i1, i2, l1, l2))
                       break;
                    if (kind > 32)
                       kind = 32;
                    this.jjCheckNAdd(6);
                    break;
                 default:
                    break;
              }
           } while(i !== startsAt);
        }
        if (kind !== 0x7fffffff)
        {
           this.jjmatchedKind = kind;
           this.jjmatchedPos = curPos;
           kind = 0x7fffffff;
        }
        ++curPos;
        if ((i = this.jjnewStateCnt) === (startsAt = 7 - (this.jjnewStateCnt = startsAt)))
           return curPos;
        try {
        this.curChar = this.input_stream.readChar();
      } catch (e) {
        if (e instanceof IOException) return curPos;
        throw e;
      }
     }
  }

}

void QueryParserConstants;
void jjtoSkip;
