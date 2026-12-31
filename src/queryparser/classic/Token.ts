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

// Port of org.apache.lucene.queryparser.classic.Token (Lucene 5.2.1, JavaCC generated).

/** Describes the input token stream. */
export class Token {
  /** An integer that describes the kind of this token. */
  kind = 0;
  /** The line number of the first character of this Token. */
  beginLine = 0;
  /** The column number of the first character of this Token. */
  beginColumn = 0;
  /** The line number of the last character of this Token. */
  endLine = 0;
  /** The column number of the last character of this Token. */
  endColumn = 0;
  /** The string image of the token. */
  image: string | null = null;
  /** A reference to the next regular (non-special) token from the input stream. */
  next: Token | null = null;
  /** This field is used to access special tokens that occur prior to this token, but after the immediately preceding regular (non-special) token. */
  specialToken: Token | null = null;

  /** An optional attribute value of the Token. */
  getValue(): unknown {
    return null;
  }

  /** No-argument constructor, or constructs a new token for the specified Image (and kind). */
  constructor(kind?: number, image: string | null = null) {
    if (kind !== undefined) {
      this.kind = kind;
      this.image = image;
    }
  }

  /** Returns the image. */
  toString(): string {
    return this.image as string;
  }

  /** Returns a new Token object, by default. */
  static newToken(ofKind: number, image: string | null = null): Token {
    return new Token(ofKind, image);
  }
}
