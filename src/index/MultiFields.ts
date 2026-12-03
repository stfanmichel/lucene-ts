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

// Port of org.apache.lucene.index.MultiFields (Lucene 5.2.1) -- PARTIAL.
// Not ported: getMergedFieldInfos / getIndexedFields (need FieldInfos.Builder, which is index-writing code).
// Deviations: the iterator merges the sub-iterators eagerly (sorted, duplicates removed, UTF-16 code unit order like
// String.compareTo); the terms cache is a plain Map.

import type { Bits } from "../util/Bits.js";
import type { BytesRef } from "../util/BytesRef.js";
import { lassert } from "../util/assertions.js";
import { Fields } from "./Fields.js";
import type { IndexReader } from "./IndexReader.js";
import { MultiBits } from "./MultiBits.js";
import { MultiTerms } from "./MultiTerms.js";
import { PostingsEnum } from "./PostingsEnum.js";
import { ReaderSlice } from "./ReaderSlice.js";
import type { Terms } from "./Terms.js";

/**
 * Exposes flex API, merged from flex API of sub-segments. This is useful when you're interacting with an {@link
 * IndexReader} implementation that consists of sequential sub-readers (eg {@link DirectoryReader} or {@link
 * MultiReader}).
 * <p><b>NOTE</b>: for composite readers, you'll get better performance by gathering the sub readers using
 * {@link IndexReader.getContext} to get the atomic leaves and then operate per-LeafReader, instead of using this
 * class.</p>
 * @lucene.experimental
 */
export class MultiFields extends Fields {
  private readonly subs: readonly Fields[];
  private readonly subSlices: readonly ReaderSlice[];
  private readonly terms_ = new Map<string, Terms>();

  /**
   * Returns a single {@link Fields} instance for this reader, merging fields/terms/docs/positions on the fly. This
   * method will return null if the reader has no postings.
   * <p><b>NOTE</b>: this is a slow way to access postings. It's best to get the sub-readers and iterate through them
   * yourself.</p>
   */
  static getFields(reader: IndexReader): Fields {
    const leaves = reader.leaves();
    switch (leaves.length) {
      case 1:
        // already an atomic reader / reader with one leave
        return leaves[0].reader().fields();
      default: {
        const fields: Fields[] = [];
        const slices: ReaderSlice[] = [];
        for (const ctx of leaves) {
          const r = ctx.reader();
          const f = r.fields();
          fields.push(f);
          slices.push(new ReaderSlice(ctx.docBase, r.maxDoc(), fields.length - 1));
        }
        if (fields.length === 1) {
          // only one reader has fields
          return fields[0];
        } else {
          return new MultiFields(fields, slices);
        }
      }
    }
  }

  /**
   * Returns a single {@link Bits} instance for this reader, merging live Documents on the fly. This method will
   * return null if the reader has no deletions.
   * <p><b>NOTE</b>: this is a very slow way to access live docs. For example, each Bits access will require a binary search. It's better to get the sub-readers and iterate through them yourself.</p>
   */
  static getLiveDocs(reader: IndexReader): Bits | null {
    if (reader.hasDeletions()) {
      const leaves = reader.leaves();
      const size = leaves.length;
      lassert(() => size > 0, () => "A reader with deletions must have at least one leave");
      if (size === 1) {
        return leaves[0].reader().getLiveDocs();
      }
      const liveDocs: (Bits | null)[] = new Array<Bits | null>(size);
      const starts = new Int32Array(size + 1);
      for (let i = 0; i < size; i++) {
        // record all liveDocs, even if they are null
        const ctx = leaves[i];
        liveDocs[i] = ctx.reader().getLiveDocs();
        starts[i] = ctx.docBase;
      }
      starts[size] = reader.maxDoc();
      return new MultiBits(liveDocs, starts, true);
    } else {
      return null;
    }
  }

  /** This method may return null if the field does not exist or if the reader has no postings. */
  static getTerms(r: IndexReader, field: string): Terms | null {
    return MultiFields.getFields(r).terms(field);
  }

  /**
   * Returns {@link PostingsEnum} for the specified field and term (with the given flags, default
   * {@link PostingsEnum.FREQS}). This will return null if the field or term does not exist.
   */
  static getTermDocsEnum(r: IndexReader, liveDocs: Bits | null, field: string, term: BytesRef, flags: number = PostingsEnum.FREQS): PostingsEnum | null {
    lassert(() => field !== null);
    lassert(() => term !== null);
    const terms = MultiFields.getTerms(r, field);
    if (terms !== null) {
      const termsEnum = terms.iterator();
      if (termsEnum.seekExact(term)) {
        return termsEnum.postings(liveDocs, null, flags);
      }
    }
    return null;
  }

  /**
   * Returns {@link PostingsEnum} for the specified field and term, with positions (flags default
   * {@link PostingsEnum.ALL}). This will return null if the field or term does not exist or positions were not indexed.
   */
  static getTermPositionsEnum(r: IndexReader, liveDocs: Bits | null, field: string, term: BytesRef, flags: number = PostingsEnum.ALL): PostingsEnum | null {
    lassert(() => field !== null);
    lassert(() => term !== null);
    const terms = MultiFields.getTerms(r, field);
    if (terms !== null) {
      const termsEnum = terms.iterator();
      if (termsEnum.seekExact(term)) {
        return termsEnum.postings(liveDocs, null, flags);
      }
    }
    return null;
  }

  /** Expert: construct a new MultiFields instance directly. @lucene.internal */
  // TODO: why is this public?
  constructor(subs: readonly Fields[], subSlices: readonly ReaderSlice[]) {
    super();
    this.subs = subs;
    this.subSlices = subSlices;
  }

  [Symbol.iterator](): Iterator<string> {
    const names = new Set<string>();
    for (const sub of this.subs) {
      for (const f of sub) names.add(f);
    }
    // String.compareTo orders by UTF-16 code units, like the default JS sort
    return Array.from(names).sort()[Symbol.iterator]();
  }

  terms(field: string): Terms | null {
    let result = this.terms_.get(field);
    if (result !== undefined) return result;

    // Lazy init: first time this field is requested, we create & add to terms:
    const subs2: Terms[] = [];
    const slices2: ReaderSlice[] = [];

    // Gather all sub-readers that share this field
    for (let i = 0; i < this.subs.length; i++) {
      const terms = this.subs[i].terms(field);
      if (terms !== null) {
        subs2.push(terms);
        slices2.push(this.subSlices[i]);
      }
    }
    if (subs2.length === 0) {
      return null;
      // don't cache this case with an unbounded cache, since the number of fields that don't exist is unbounded.
    } else {
      result = new MultiTerms(subs2, slices2);
      this.terms_.set(field, result);
    }

    return result;
  }

  size(): number {
    return -1;
  }
}
