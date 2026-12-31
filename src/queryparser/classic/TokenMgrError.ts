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

// Port of org.apache.lucene.queryparser.classic.TokenMgrError (Lucene 5.2.1, JavaCC generated).

/** Token Manager Error. */
export class TokenMgrError extends Error {
  /** Lexical error occurred. */
  static readonly LEXICAL_ERROR = 0;
  /** An attempt was made to create a second instance of a static token manager. */
  static readonly STATIC_LEXER_ERROR = 1;
  /** Tried to change to an invalid lexical state. */
  static readonly INVALID_LEXICAL_STATE = 2;
  /** Detected (and bailed out of) an infinite loop in the token manager. */
  static readonly LOOP_DETECTED = 3;

  /** Indicates the reason why the exception is thrown. It will have one of the above 4 values. */
  errorCode = 0;

  /** Replaces unprintable characters by their escaped (or unicode escaped) equivalents in the given string */
  protected static addEscapes(str: string): string {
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

  /** Returns a detailed message for the Error when it is thrown by the token manager to indicate a lexical error. */
  protected static LexicalError(EOFSeen: boolean, _lexState: number, errorLine: number, errorColumn: number, errorAfter: string, curChar: number): string {
    return (
      "Lexical error at line " +
      errorLine +
      ", column " +
      errorColumn +
      ".  Encountered: " +
      (EOFSeen ? "<EOF> " : '"' + TokenMgrError.addEscapes(String.fromCharCode(curChar)) + '"' + " (" + curChar + "), ") +
      'after : "' +
      TokenMgrError.addEscapes(errorAfter) +
      '"'
    );
  }

  /** Constructor with message and reason, or the full lexical error description. */
  constructor(message?: string, reason?: number);
  constructor(EOFSeen: boolean, lexState: number, errorLine: number, errorColumn: number, errorAfter: string, curChar: number, reason: number);
  constructor(a?: string | boolean, b?: number, errorColumn?: number, c?: number, errorAfter?: string, curChar?: number, reason?: number) {
    if (typeof a === "boolean") {
      super(TokenMgrError.LexicalError(a, b!, errorColumn!, c!, errorAfter!, curChar!));
      this.errorCode = reason!;
    } else {
      super(a);
      if (b !== undefined) this.errorCode = b;
    }
    this.name = "TokenMgrError";
  }

  /** Throwable.initCause */
  initCause(cause: unknown): this {
    (this as { cause?: unknown }).cause = cause;
    return this;
  }
}
