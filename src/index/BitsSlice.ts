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

// Port of org.apache.lucene.index.BitsSlice (Lucene 5.2.1).

import { RuntimeException } from "../errors.js";
import type { Bits } from "../util/Bits.js";
import { lassert } from "../util/assertions.js";
import type { ReaderSlice } from "./ReaderSlice.js";

/** Exposes a slice of an existing Bits as a new Bits. @lucene.internal */
export class BitsSlice implements Bits {
  private readonly parent: Bits;
  private readonly start: number;
  private readonly length_: number;

  /** Sole constructor. */
  constructor(parent: Bits, slice: ReaderSlice) {
    this.parent = parent;
    this.start = slice.start;
    this.length_ = slice.length;
    lassert(() => this.length_ >= 0, () => "length=" + this.length_);
  }

  get(doc: number): boolean {
    if (doc >= this.length_) {
      throw new RuntimeException("doc " + doc + " is out of bounds 0 .. " + (this.length_ - 1));
    }
    lassert(() => doc < this.length_, () => "doc=" + doc + " length=" + this.length_);
    return this.parent.get(doc + this.start);
  }

  length(): number {
    return this.length_;
  }
}
