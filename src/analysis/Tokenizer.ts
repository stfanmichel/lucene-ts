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

// Port of org.apache.lucene.analysis.Tokenizer (Lucene 5.2.1).

import { IllegalStateException, NullPointerException } from "../errors.js";
import { Reader } from "../io/Reader.js";
import type { AttributeFactory } from "../util/AttributeFactory.js";
import { CharFilter } from "./CharFilter.js";
import { TokenStream } from "./TokenStream.js";

/** A Tokenizer is a TokenStream whose input is a Reader. */
export abstract class Tokenizer extends TokenStream {
  /** The text source for this Tokenizer. */
  protected input: Reader = ILLEGAL_STATE_READER;

  /** Pending reader: not actually assigned to input until reset() */
  private inputPending: Reader = ILLEGAL_STATE_READER;

  /** Construct a tokenizer with no input, awaiting a call to {@link #setReader(java.io.Reader)} to provide input. */
  protected constructor();
  /** Construct a tokenizer with no input, awaiting a call to {@link #setReader(java.io.Reader)} to provide input. */
  protected constructor(factory: AttributeFactory);
  protected constructor(factory?: AttributeFactory) {
    if (factory === undefined) super();
    else super(factory);
  }

  /** {@inheritDoc} */
  override close(): void {
    this.input.close();
    // LUCENE-2387: don't hold onto Reader after close, so GC can reclaim
    this.inputPending = this.input = ILLEGAL_STATE_READER;
  }

  /** Return the corrected offset. If {@link #input} is a {@link CharFilter} subclass this method calls {@link CharFilter#correctOffset}, else returns <code>currentOff</code>. */
  protected correctOffset(currentOff: number): number {
    return this.input instanceof CharFilter ? this.input.correctOffset(currentOff) : currentOff;
  }

  /** Expert: Set a new reader on the Tokenizer. Typically, an analyzer (in its tokenStream method) will use this to re-use a previously created tokenizer. */
  setReader(input: Reader): void {
    if (input === null || input === undefined) {
      throw new NullPointerException("input must not be null");
    } else if (this.input !== ILLEGAL_STATE_READER) {
      // TODO: if we ever get TestCase.rethrow() throw it instead here
      throw new IllegalStateException("TokenStream contract violation: close() call missing");
    }
    this.inputPending = input;
    this.setReaderTestPoint();
  }

  override reset(): void {
    super.reset();
    this.input = this.inputPending;
    this.inputPending = ILLEGAL_STATE_READER;
  }

  // only used for testing
  /** @internal */
  setReaderTestPoint(): void {}
}

const ILLEGAL_STATE_READER: Reader = new (class extends Reader {
  read(_cbuf: Uint16Array, _off: number, _len: number): number {
    throw new IllegalStateException(
      "TokenStream contract violation: reset()/close() call missing, reset() called multiple times, or subclass does not call super.reset(). Please see Javadocs of TokenStream class for more information about the correct consuming workflow.",
    );
  }

  close(): void {}
})();
