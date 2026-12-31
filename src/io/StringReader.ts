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

// Port of java.io.StringReader.

import { IOException } from "../errors.js";
import { Reader } from "./Reader.js";

/** A character stream whose source is a string. */
export class StringReader extends Reader {
  private str: string | null;
  private readonly length: number;
  private next = 0;

  constructor(s: string) {
    super();
    this.str = s;
    this.length = s.length;
  }

  private ensureOpen(): void {
    if (this.str === null) throw new IOException("Stream closed");
  }

  read(cbuf: Uint16Array, off: number, len: number): number {
    this.ensureOpen();
    if (off < 0 || len < 0 || off + len > cbuf.length) throw new RangeError("IndexOutOfBounds");
    if (len === 0) return 0;
    if (this.next >= this.length) return -1;
    const n = Math.min(this.length - this.next, len);
    for (let i = 0; i < n; i++) cbuf[off + i] = this.str!.charCodeAt(this.next + i);
    this.next += n;
    return n;
  }

  override ready(): boolean {
    this.ensureOpen();
    return true;
  }

  close(): void {
    this.str = null;
  }
}
