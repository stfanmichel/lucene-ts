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

// Port of org.apache.lucene.index.BaseCompositeReader (Lucene 5.2.1).
// IndexWriter.getActualMaxDocs() is IndexWriter.MAX_DOCS = Integer.MAX_VALUE - 128 (IndexWriter is not ported).

import { IllegalArgumentException } from "../errors.js";
import { CompositeReader } from "./CompositeReader.js";
import { CorruptIndexException } from "./CorruptIndexException.js";
import type { Fields } from "./Fields.js";
import type { IndexReader } from "./IndexReader.js";
import { ReaderUtil } from "./ReaderUtil.js";
import type { StoredFieldVisitor } from "./StoredFieldVisitor.js";
import type { Term } from "./Term.js";

const MAX_DOCS = 2147483647 - 128;

/**
 * Base class for implementing {@link CompositeReader}s based on an array of sub-readers. The implementing class has to
 * add code for correctly refcounting and closing the sub-readers.
 */
export abstract class BaseCompositeReader<R extends IndexReader> extends CompositeReader {
  private readonly subReaders: R[];
  private readonly starts: Int32Array; // 1st docno for each reader
  private readonly maxDoc_: number;
  private readonly numDocs_: number;

  /**
   * Constructs a {@code BaseCompositeReader} on the given subReaders.
   * @param subReaders the wrapped sub-readers. This array is returned by {@link getSequentialSubReaders} and used to resolve the correct subreader for docID-based methods. <b>Please note:</b> This array is <b>not</b> cloned and not protected for modification, the subclass is responsible to do this.
   */
  protected constructor(subReaders: R[]) {
    super();
    this.subReaders = subReaders;
    this.starts = new Int32Array(subReaders.length + 1); // build starts array
    let maxDoc = 0;
    let numDocs = 0;
    for (let i = 0; i < subReaders.length; i++) {
      this.starts[i] = maxDoc;
      const r = subReaders[i];
      maxDoc += r.maxDoc(); // compute maxDocs
      numDocs += r.numDocs(); // compute numDocs
      r.registerParentReader(this);
    }

    if (maxDoc > MAX_DOCS) {
      if (this.isDirectoryReader()) {
        // A single index has too many documents and it is corrupt (IndexWriter prevents this as of LUCENE-6299)
        throw new CorruptIndexException("Too many documents: an index cannot exceed " + MAX_DOCS + " but readers have total maxDoc=" + maxDoc, "[" + subReaders.join(", ") + "]");
      } else {
        // Caller is building a MultiReader and it has too many documents; this case is just illegal arguments:
        throw new IllegalArgumentException("Too many documents: composite IndexReaders cannot exceed " + MAX_DOCS + " but readers have total maxDoc=" + maxDoc);
      }
    }

    this.maxDoc_ = maxDoc;
    this.starts[subReaders.length] = this.maxDoc_;
    this.numDocs_ = numDocs;
  }

  /** Java: {@code this instanceof DirectoryReader}; overridden by DirectoryReader (avoids a circular import). @internal */
  protected isDirectoryReader(): boolean {
    return false;
  }

  getTermVectors(docID: number): Fields | null {
    this.ensureOpen();
    const i = this.readerIndex(docID); // find subreader num
    return this.subReaders[i].getTermVectors(docID - this.starts[i]); // dispatch to subreader
  }

  numDocs(): number {
    // Don't call ensureOpen() here (it could affect performance)
    return this.numDocs_;
  }

  maxDoc(): number {
    // Don't call ensureOpen() here (it could affect performance)
    return this.maxDoc_;
  }

  protected documentVisit(docID: number, visitor: StoredFieldVisitor): void {
    this.ensureOpen();
    const i = this.readerIndex(docID); // find subreader num
    this.subReaders[i].document(docID - this.starts[i], visitor); // dispatch to subreader
  }

  docFreq(term: Term): number {
    this.ensureOpen();
    let total = 0; // sum freqs in subreaders
    for (let i = 0; i < this.subReaders.length; i++) {
      total += this.subReaders[i].docFreq(term);
    }
    return total;
  }

  totalTermFreq(term: Term): number {
    this.ensureOpen();
    let total = 0; // sum freqs in subreaders
    for (let i = 0; i < this.subReaders.length; i++) {
      const sub = this.subReaders[i].totalTermFreq(term);
      if (sub === -1) {
        return -1;
      }
      total += sub;
    }
    return total;
  }

  getSumDocFreq(field: string): number {
    this.ensureOpen();
    let total = 0; // sum doc freqs in subreaders
    for (const reader of this.subReaders) {
      const sub = reader.getSumDocFreq(field);
      if (sub === -1) {
        return -1; // if any of the subs doesn't support it, return -1
      }
      total += sub;
    }
    return total;
  }

  getDocCount(field: string): number {
    this.ensureOpen();
    let total = 0; // sum doc counts in subreaders
    for (const reader of this.subReaders) {
      const sub = reader.getDocCount(field);
      if (sub === -1) {
        return -1; // if any of the subs doesn't support it, return -1
      }
      total += sub;
    }
    return total;
  }

  getSumTotalTermFreq(field: string): number {
    this.ensureOpen();
    let total = 0; // sum doc total term freqs in subreaders
    for (const reader of this.subReaders) {
      const sub = reader.getSumTotalTermFreq(field);
      if (sub === -1) {
        return -1; // if any of the subs doesn't support it, return -1
      }
      total += sub;
    }
    return total;
  }

  /** Helper method for subclasses to get the corresponding reader for a doc ID @internal protected in Java */
  protected readerIndex(docID: number): number {
    if (docID < 0 || docID >= this.maxDoc_) {
      throw new IllegalArgumentException("docID must be >= 0 and < maxDoc=" + this.maxDoc_ + " (got docID=" + docID + ")");
    }
    return ReaderUtil.subIndex(docID, this.starts);
  }

  /** Helper method for subclasses to get the docBase of the given sub-reader index. @internal protected in Java */
  protected readerBase(readerIndex: number): number {
    if (readerIndex < 0 || readerIndex >= this.subReaders.length) {
      throw new IllegalArgumentException("readerIndex must be >= 0 and < getSequentialSubReaders().size()");
    }
    return this.starts[readerIndex];
  }

  getSequentialSubReaders(): readonly R[] {
    return this.subReaders;
  }
}
