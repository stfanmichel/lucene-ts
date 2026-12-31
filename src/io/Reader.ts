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

// Port of java.io.Reader (the part Lucene uses).
// Deviation: char[] is a Uint16Array; read() overloads are read() and read(cbuf, off, len); no mark/reset/transferTo.

import type { Closeable } from "./Closeable.js";
import { IllegalArgumentException } from "../errors.js";

/** Abstract class for reading character streams. */
export abstract class Reader implements Closeable {
  /** Reads characters into a portion of an array; returns the number of characters read, or -1 at end of stream. */
  abstract read(cbuf: Uint16Array, off: number, len: number): number;

  /** Reads a single character: its UTF-16 code unit, or -1 at end of stream. */
  readOne(): number {
    const cb = new Uint16Array(1);
    if (this.read(cb, 0, 1) === -1) return -1;
    return cb[0]!;
  }

  /** Skips characters. */
  skip(n: number): number {
    if (n < 0) throw new IllegalArgumentException("skip value is negative");
    const nn = Math.min(n, 8192);
    const skipBuffer = new Uint16Array(nn);
    let r = n;
    while (r > 0) {
      const nc = this.read(skipBuffer, 0, Math.min(r, nn));
      if (nc === -1) break;
      r -= nc;
    }
    return n - r;
  }

  /** Tells whether this stream is ready to be read. */
  ready(): boolean {
    return false;
  }

  /** Closes the stream and releases any system resources associated with it. */
  abstract close(): void;
}
