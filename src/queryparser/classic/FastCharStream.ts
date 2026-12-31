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

// Port of org.apache.lucene.queryparser.classic.FastCharStream (Lucene 5.2.1).

import { IOException } from "../../errors.js";
import type { Reader } from "../../io/Reader.js";
import type { CharStream } from "./CharStream.js";

/** An efficient implementation of JavaCC's CharStream interface. */
export class FastCharStream implements CharStream {
  buffer: Uint16Array | null = null;

  bufferLength = 0; // end of valid chars
  bufferPosition = 0; // next char to read

  tokenStart = 0; // offset in buffer
  bufferStart = 0; // position in file of buffer

  input: Reader; // source of chars

  /** Constructs from a Reader. */
  constructor(r: Reader) {
    this.input = r;
  }

  readChar(): number {
    if (this.bufferPosition >= this.bufferLength) this.refill();
    return this.buffer![this.bufferPosition++]!;
  }

  private refill(): void {
    const newPosition = this.bufferLength - this.tokenStart;

    if (this.tokenStart === 0) {
      // token won't fit in buffer
      if (this.buffer === null) {
        // first time: alloc buffer
        this.buffer = new Uint16Array(2048);
      } else if (this.bufferLength === this.buffer.length) {
        // grow buffer
        const newBuffer = new Uint16Array(this.buffer.length * 2);
        newBuffer.set(this.buffer.subarray(0, this.bufferLength));
        this.buffer = newBuffer;
      }
    } else {
      // shift token to front
      this.buffer!.copyWithin(0, this.tokenStart, this.tokenStart + newPosition);
    }

    this.bufferLength = newPosition; // update state
    this.bufferPosition = newPosition;
    this.bufferStart += this.tokenStart;
    this.tokenStart = 0;

    const charsRead = this.input.read(this.buffer!, newPosition, this.buffer!.length - newPosition); // fill space in buffer
    if (charsRead === -1) throw new IOException("read past eof");
    else this.bufferLength += charsRead;
  }

  BeginToken(): number {
    this.tokenStart = this.bufferPosition;
    return this.readChar();
  }

  backup(amount: number): void {
    this.bufferPosition -= amount;
  }

  GetImage(): string {
    let s = "";
    const b = this.buffer!.subarray(this.tokenStart, this.bufferPosition);
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return s;
  }

  GetSuffix(len: number): Uint16Array {
    return this.buffer!.slice(this.bufferPosition - len, this.bufferPosition);
  }

  Done(): void {
    try {
      this.input.close();
    } catch {
      // ignore
    }
  }

  getColumn(): number {
    return this.bufferStart + this.bufferPosition;
  }

  getLine(): number {
    return 1;
  }

  getEndColumn(): number {
    return this.bufferStart + this.bufferPosition;
  }

  getEndLine(): number {
    return 1;
  }

  getBeginColumn(): number {
    return this.bufferStart + this.tokenStart;
  }

  getBeginLine(): number {
    return 1;
  }
}
