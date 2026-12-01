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

// Port of org.apache.lucene.index.PostingsEnum (Lucene 5.2.1).

import { DocIdSetIterator } from "../search/DocIdSetIterator.js";
import { AttributeSource } from "../util/AttributeSource.js";
import type { BytesRef } from "../util/BytesRef.js";

/** Iterates through the postings. NOTE: you must first call {@link nextDoc} before using any of the per-doc methods. */
export abstract class PostingsEnum extends DocIdSetIterator {
  /** Flag to pass to {@link TermsEnum.postings} if you don't require per-document postings in the returned enum. */
  static readonly NONE = 0;
  /** Flag to pass to {@link TermsEnum.postings} if you require term frequencies in the returned enum. */
  static readonly FREQS = 1 << 3;
  /** Flag to pass to {@link TermsEnum.postings} if you require term positions in the returned enum. */
  static readonly POSITIONS = PostingsEnum.FREQS | (1 << 4);
  /** Flag to pass to {@link TermsEnum.postings} if you require offsets in the returned enum. */
  static readonly OFFSETS = PostingsEnum.POSITIONS | (1 << 5);
  /** Flag to pass to {@link TermsEnum.postings} if you require payloads in the returned enum. */
  static readonly PAYLOADS = PostingsEnum.POSITIONS | (1 << 6);
  /** Flag to pass to {@link TermsEnum.postings} to get positions, payloads and offsets in the returned enum */
  static readonly ALL = PostingsEnum.OFFSETS | PostingsEnum.PAYLOADS;

  /** Returns true if the passed in flags require the feature */
  static featureRequested(flags: number, feature: number): boolean {
    return (flags & feature) === feature;
  }

  private atts: AttributeSource | null = null;

  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {
    super();
  }

  /**
   * Returns term frequency in the current document, or 1 if the field was indexed with
   * {@link IndexOptions.DOCS}. Do not call this before {@link nextDoc} is first called, nor after {@link nextDoc}
   * returns {@link DocIdSetIterator.NO_MORE_DOCS}.
   */
  abstract freq(): number;

  /** Returns the related attributes. */
  attributes(): AttributeSource {
    if (this.atts === null) this.atts = new AttributeSource();
    return this.atts;
  }

  /**
   * Returns the next position, or -1 if positions were not indexed. Calling this more than {@link freq} times is
   * undefined.
   */
  abstract nextPosition(): number;

  /** Returns start offset for the current position, or -1 if offsets were not indexed. */
  abstract startOffset(): number;

  /** Returns end offset for the current position, or -1 if offsets were not indexed. */
  abstract endOffset(): number;

  /** Returns the payload at this position, or null if no payload was indexed. The returned BytesRef may be reused. */
  abstract getPayload(): BytesRef | null;
}
