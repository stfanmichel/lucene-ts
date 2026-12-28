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

// Port of org.apache.lucene.search.spans.TermSpans (Lucene 5.2.1).

import { NullPointerException } from "../../errors.js";
import type { PostingsEnum } from "../../index/PostingsEnum.js";
import type { Term } from "../../index/Term.js";
import { lassert } from "../../util/assertions.js";
import { DocIdSetIterator } from "../DocIdSetIterator.js";
import { Spans } from "./Spans.js";

/** Expert: Public for extension only. This does not work correctly for terms that indexed at position Integer.MAX_VALUE. */
export class TermSpans extends Spans {
  protected readonly postings: PostingsEnum;
  protected readonly term: Term;
  protected doc: number;
  protected freq: number = 0;
  protected count: number = 0;
  protected position: number;
  protected readPayload = false;

  constructor(postings: PostingsEnum, term: Term) {
    super();
    if (postings === null || postings === undefined) throw new NullPointerException();
    if (term === null || term === undefined) throw new NullPointerException();
    this.postings = postings;
    this.term = term;
    this.doc = -1;
    this.position = -1;
  }

  nextDoc(): number {
    this.doc = this.postings.nextDoc();
    if (this.doc !== DocIdSetIterator.NO_MORE_DOCS) {
      this.freq = this.postings.freq();
      lassert(() => this.freq >= 1);
      this.count = 0;
    }
    this.position = -1;
    return this.doc;
  }

  advance(target: number): number {
    lassert(() => target > this.doc);
    this.doc = this.postings.advance(target);
    if (this.doc !== DocIdSetIterator.NO_MORE_DOCS) {
      this.freq = this.postings.freq();
      lassert(() => this.freq >= 1);
      this.count = 0;
    }
    this.position = -1;
    return this.doc;
  }

  docID(): number {
    return this.doc;
  }

  nextStartPosition(): number {
    if (this.count === this.freq) {
      lassert(() => this.position !== Spans.NO_MORE_POSITIONS);
      return (this.position = Spans.NO_MORE_POSITIONS);
    }
    const prevPosition = this.position;
    this.position = this.postings.nextPosition();
    lassert(
      () => this.position >= prevPosition,
      () => "prevPosition=" + prevPosition + " > position=" + this.position,
    );
    lassert(() => this.position !== Spans.NO_MORE_POSITIONS); // int endPosition not possible
    this.count++;
    this.readPayload = false;
    return this.position;
  }

  startPosition(): number {
    return this.position;
  }

  endPosition(): number {
    return this.position === -1 ? -1 : this.position !== Spans.NO_MORE_POSITIONS ? this.position + 1 : Spans.NO_MORE_POSITIONS;
  }

  cost(): number {
    return this.postings.cost();
  }

  getPayload(): Array<Uint8Array | null> {
    const payload = this.postings.getPayload();
    this.readPayload = true;
    let bytes: Uint8Array | null;
    if (payload !== null) {
      bytes = payload.bytes.slice(payload.offset, payload.offset + payload.length);
    } else {
      bytes = null;
    }
    return [bytes];
  }

  isPayloadAvailable(): boolean {
    return this.readPayload === false && this.postings.getPayload() !== null;
  }

  override toString(): string {
    return (
      "spans(" +
      this.term.toString() +
      ")@" +
      (this.doc === -1 ? "START" : this.doc === DocIdSetIterator.NO_MORE_DOCS ? "ENDDOC" : this.doc + " - " + (this.position === Spans.NO_MORE_POSITIONS ? "ENDPOS" : this.position))
    );
  }

  getPostings(): PostingsEnum {
    return this.postings;
  }
}
