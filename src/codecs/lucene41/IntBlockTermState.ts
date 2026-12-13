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

// Port of org.apache.lucene.codecs.lucene41.IntBlockTermState (Lucene 5.2.1 backward-codecs). File pointers are numbers.

import type { TermState } from "../../index/TermState.js";
import { BlockTermState } from "../BlockTermState.js";

/**
 * term state for Lucene 4.1 postings format
 * @deprecated only for reading old 4.x segments
 */
export class IntBlockTermState extends BlockTermState {
  /** file pointer to the start of the doc ids enumeration, in .doc file */
  docStartFP = 0;
  /** file pointer to the start of the positions enumeration, in .pos file */
  posStartFP = 0;
  /** file pointer to the start of the payloads enumeration, in .pay file */
  payStartFP = 0;
  /** file offset for the start of the skip list, relative to docStartFP, if there are more than {@link BLOCK_SIZE} docs; otherwise -1 */
  skipOffset = -1;
  /** file offset for the last position in the last block, if there are more than {@link BLOCK_SIZE} positions; otherwise -1 */
  lastPosBlockOffset = -1;
  /** docid when there is a single pulsed posting, otherwise -1. freq is always implicitly totalTermFreq in this case. */
  singletonDocID = -1;

  /** Sole constructor. */
  constructor() {
    super();
  }

  override clone(): IntBlockTermState {
    const other = new IntBlockTermState();
    other.copyFrom(this);
    return other;
  }

  override copyFrom(_other: TermState): void {
    super.copyFrom(_other);
    const other = _other as IntBlockTermState;
    this.docStartFP = other.docStartFP;
    this.posStartFP = other.posStartFP;
    this.payStartFP = other.payStartFP;
    this.lastPosBlockOffset = other.lastPosBlockOffset;
    this.skipOffset = other.skipOffset;
    this.singletonDocID = other.singletonDocID;
  }

  override toString(): string {
    return (
      super.toString() + " docStartFP=" + this.docStartFP + " posStartFP=" + this.posStartFP + " payStartFP=" + this.payStartFP +
      " lastPosBlockOffset=" + this.lastPosBlockOffset + " singletonDocID=" + this.singletonDocID
    );
  }
}
