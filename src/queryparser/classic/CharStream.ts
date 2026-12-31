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

// Port of org.apache.lucene.queryparser.classic.CharStream (Lucene 5.2.1, JavaCC generated).
// Deviation: char is a number (UTF-16 code unit); char[] is a Uint16Array.

/** This interface describes a character stream that maintains line and column number positions of the characters. */
export interface CharStream {
  /** Returns the next character from the selected input. The method of selecting the input is the responsibility of the class implementing this interface. */
  readChar(): number;
  /** @deprecated */
  getColumn(): number;
  /** @deprecated */
  getLine(): number;
  /** Returns the column number of the last character for current token (being matched after the last call to BeginTOken). */
  getEndColumn(): number;
  /** Returns the line number of the last character for current token (being matched after the last call to BeginTOken). */
  getEndLine(): number;
  /** Returns the column number of the first character for current token (being matched after the last call to BeginTOken). */
  getBeginColumn(): number;
  /** Returns the line number of the first character for current token (being matched after the last call to BeginTOken). */
  getBeginLine(): number;
  /** Backs up the input stream by amount steps. Lexer calls this method if it had already read some characters, but could not use them to match a (longer) token. */
  backup(amount: number): void;
  /** Returns the next character that marks the beginning of the next token. All characters must remain in the buffer between two successive calls to this method to implement backup correctly. */
  BeginToken(): number;
  /** Returns a string made up of characters from the marked token beginning to the current buffer position. */
  GetImage(): string;
  /** Returns an array of characters that make up the suffix of length 'len' for the currently matched token. */
  GetSuffix(len: number): Uint16Array;
  /** The lexer calls this function to indicate that it is done with the stream and hence implementations can free any resources held by this class. */
  Done(): void;
}
