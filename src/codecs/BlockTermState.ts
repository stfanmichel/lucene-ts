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

// Port of org.apache.lucene.codecs.BlockTermState (Lucene 5.2.1).

import { OrdTermState } from "../index/OrdTermState.js";
import type { TermState } from "../index/TermState.js";
import { lassert } from "../util/assertions.js";

/**
 * Holds all state required for {@link PostingsReaderBase} to produce a {@link PostingsEnum} without re-seeking the
 * terms dict.
 */
export class BlockTermState extends OrdTermState {
  /** how many docs have this term */
  docFreq = 0;
  /** total number of occurrences of this term (a number: it never exceeds 2^53 in practice) */
  totalTermFreq = 0;

  /** the term's ord in the current block */
  termBlockOrd = 0;
  /** fp into the terms dict primary file (_X.tim) that holds this term */
  blockFilePointer = 0;

  /** True if this term is "real" (e.g., not an auto-prefix term or some other "secret" term) */
  isRealTerm_ = true;

  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {
    super();
  }

  override copyFrom(_other: TermState): void {
    lassert(() => _other instanceof BlockTermState, () => "can not copy from " + _other.constructor.name);
    const other = _other as BlockTermState;
    super.copyFrom(_other);
    this.docFreq = other.docFreq;
    this.totalTermFreq = other.totalTermFreq;
    this.termBlockOrd = other.termBlockOrd;
    this.blockFilePointer = other.blockFilePointer;
    this.isRealTerm_ = other.isRealTerm_;
  }

  override isRealTerm(): boolean {
    return this.isRealTerm_;
  }

  override toString(): string {
    return (
      "docFreq=" + this.docFreq + " totalTermFreq=" + this.totalTermFreq + " termBlockOrd=" + this.termBlockOrd +
      " blockFP=" + this.blockFilePointer + " isRealTerm=" + this.isRealTerm_
    );
  }
}
