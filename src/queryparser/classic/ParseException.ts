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

// Port of org.apache.lucene.queryparser.classic.ParseException (Lucene 5.2.1, JavaCC generated).
// Deviation: the line separator is always "\n"; this is the (checked) query parser exception, not java.text.ParseException.

import type { Token } from "./Token.js";

function addEscapes(str: string): string {
  let retval = "";
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    switch (c) {
      case 0:
        continue;
      case 8:
        retval += "\\b";
        continue;
      case 9:
        retval += "\\t";
        continue;
      case 10:
        retval += "\\n";
        continue;
      case 12:
        retval += "\\f";
        continue;
      case 13:
        retval += "\\r";
        continue;
      case 34:
        retval += '\\"';
        continue;
      case 39:
        retval += "\\'";
        continue;
      case 92:
        retval += "\\\\";
        continue;
      default:
        if (c < 0x20 || c > 0x7e) {
          const s = "0000" + c.toString(16);
          retval += "\\u" + s.substring(s.length - 4, s.length);
        } else {
          retval += str.charAt(i);
        }
        continue;
    }
  }
  return retval;
}

/** This exception is thrown when parse errors are encountered. */
export class ParseException extends Error {
  /** This is the last token that has been consumed successfully. */
  currentToken: Token | null = null;
  /** Each entry in this array is an array of integers. */
  expectedTokenSequences: number[][] | null = null;
  /** This is a reference to the "tokenImage" array of the generated parser within which the parse error occurred. */
  tokenImage: readonly string[] | null = null;
  /** The end of line string for this machine. */
  protected eol = "\n";

  /** This constructor is used by the method "generateParseException" in the generated parser, or takes just a message. */
  constructor(messageOrToken?: string | Token, expectedTokenSequences?: number[][], tokenImage?: readonly string[]) {
    if (typeof messageOrToken === "object" && messageOrToken !== null) {
      super(ParseException.initialise(messageOrToken, expectedTokenSequences!, tokenImage!));
      this.currentToken = messageOrToken;
      this.expectedTokenSequences = expectedTokenSequences!;
      this.tokenImage = tokenImage!;
    } else if (messageOrToken === undefined) {
      super();
    } else {
      super(messageOrToken);
    }
    this.name = "ParseException";
  }

  /** Throwable.initCause */
  initCause(cause: unknown): this {
    (this as { cause?: unknown }).cause = cause;
    return this;
  }

  /** It uses "currentToken" and "expectedTokenSequences" to generate a parse error message and returns it. */
  private static initialise(currentToken: Token, expectedTokenSequences: number[][], tokenImage: readonly string[]): string {
    const eol = "\n";
    let expected = "";
    let maxSize = 0;
    for (let i = 0; i < expectedTokenSequences.length; i++) {
      if (maxSize < expectedTokenSequences[i]!.length) maxSize = expectedTokenSequences[i]!.length;
      for (let j = 0; j < expectedTokenSequences[i]!.length; j++) {
        expected += tokenImage[expectedTokenSequences[i]![j]!] + " ";
      }
      if (expectedTokenSequences[i]![expectedTokenSequences[i]!.length - 1] !== 0) expected += "...";
      expected += eol + "    ";
    }
    let retval = 'Encountered "';
    let tok = currentToken.next!;
    for (let i = 0; i < maxSize; i++) {
      if (i !== 0) retval += " ";
      if (tok.kind === 0) {
        retval += tokenImage[0];
        break;
      }
      retval += " " + tokenImage[tok.kind];
      retval += ' "';
      retval += addEscapes(tok.image!);
      retval += ' "';
      tok = tok.next!;
    }
    retval += '" at line ' + currentToken.next!.beginLine + ", column " + currentToken.next!.beginColumn;
    retval += "." + eol;
    if (expectedTokenSequences.length === 1) retval += "Was expecting:" + eol + "    ";
    else retval += "Was expecting one of:" + eol + "    ";
    retval += expected;
    return retval;
  }
}
