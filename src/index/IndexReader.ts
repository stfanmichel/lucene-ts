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

// Port of org.apache.lucene.index.IndexReader (Lucene 5.2.1).
// Deviations: sums/frequencies are numbers; the "must extend LeafReader or CompositeReader" check of the Java
// constructor is dropped (it would need a circular import); the document(...) overloads are merged
// (document(docID, visitor) returns void, document(docID[, fieldsToLoad]) returns the Document; subclasses implement the
// abstract Java document(int, StoredFieldVisitor) as documentVisit); parent readers are
// held through WeakRef (Java: WeakHashMap); close() is not synchronized (single-threaded runtime).

import { Document } from "../document/Document.js";
import { DocumentStoredFieldVisitor } from "../document/DocumentStoredFieldVisitor.js";
import { IllegalStateException } from "../errors.js";
import type { Closeable } from "../io/Closeable.js";
import { AlreadyClosedException } from "../store/AlreadyClosedException.js";
import { addSuppressed } from "../errors.js";
import { IOUtils } from "../util/IOUtils.js";
import type { Fields } from "./Fields.js";
import type { IndexReaderContext } from "./IndexReaderContext.js";
import type { LeafReaderContext } from "./LeafReaderContext.js";
import type { StoredFieldVisitor } from "./StoredFieldVisitor.js";
import type { Term } from "./Term.js";
import type { Terms } from "./Terms.js";

/** A custom listener that's invoked when the IndexReader is closed. @lucene.internal */
export interface ReaderClosedListener {
  /** Invoked when the {@link IndexReader} is closed. */
  onClose(reader: IndexReader): void;
}

/**
 * IndexReader is an abstract class, providing an interface for accessing a point-in-time view of an index. There are two
 * different types of IndexReaders: {@link LeafReader} (atomic: stored fields, doc values, terms, postings) and
 * {@link CompositeReader} (e.g. {@link DirectoryReader}: only stored fields; get the sub-readers via
 * {@link leaves}).
 */
export abstract class IndexReader implements Closeable {
  private closed = false;
  private closedByChild = false;
  private refCount = 1;

  /** @internal package-private in Java */
  protected constructor() {}

  private readonly readerClosedListeners = new Set<ReaderClosedListener>();
  private readonly parentReaders = new Set<WeakRef<IndexReader>>();

  /** Expert: adds a {@link ReaderClosedListener}. The provided listener will be invoked when this reader is closed. @lucene.experimental */
  addReaderClosedListener(listener: ReaderClosedListener): void {
    this.ensureOpen();
    this.readerClosedListeners.add(listener);
  }

  /** Expert: remove a previously added {@link ReaderClosedListener}. @lucene.experimental */
  removeReaderClosedListener(listener: ReaderClosedListener): void {
    this.ensureOpen();
    this.readerClosedListeners.delete(listener);
  }

  /** Expert: This method is called by {@code IndexReader}s which wrap other readers (e.g. {@link CompositeReader}). @lucene.internal */
  registerParentReader(reader: IndexReader): void {
    this.ensureOpen();
    this.parentReaders.add(new WeakRef(reader));
  }

  private notifyReaderClosedListeners(th: unknown): void {
    for (const listener of Array.from(this.readerClosedListeners)) {
      try {
        listener.onClose(this);
      } catch (t) {
        if (th === null || th === undefined) {
          th = t;
        } else {
          addSuppressed(th, t);
        }
      }
    }
    IOUtils.reThrowUnchecked(th);
  }

  private reportCloseToParentReaders(): void {
    for (const ref of Array.from(this.parentReaders)) {
      const parent = ref.deref();
      if (parent === undefined) {
        this.parentReaders.delete(ref);
        continue;
      }
      parent.closedByChild = true;
      // recurse:
      parent.reportCloseToParentReaders();
    }
  }

  /** Expert: returns the current refCount for this reader */
  getRefCount(): number {
    // NOTE: don't ensureOpen, so that callers can see refCount is 0 (reader is closed)
    return this.refCount;
  }

  /** Expert: increments the refCount of this IndexReader instance. */
  incRef(): void {
    if (!this.tryIncRef()) {
      this.ensureOpen();
    }
  }

  /** Expert: increments the refCount of this IndexReader instance only if the IndexReader has not been closed yet and returns <code>true</code> iff the refCount was successfully incremented, otherwise <code>false</code>. */
  tryIncRef(): boolean {
    if (this.refCount > 0) {
      this.refCount++;
      return true;
    }
    return false;
  }

  /** Expert: decreases the refCount of this IndexReader instance. If the refCount drops to 0, then this reader is closed. */
  decRef(): void {
    // only check refcount here (don't call ensureOpen()), so we can still close the reader if it was made invalid by a child:
    if (this.refCount <= 0) {
      throw new AlreadyClosedException("this IndexReader is closed");
    }

    const rc = --this.refCount;
    if (rc === 0) {
      this.closed = true;
      let throwable: unknown = null;
      try {
        this.doClose();
      } catch (th) {
        throwable = th;
      } finally {
        try {
          this.reportCloseToParentReaders();
        } finally {
          this.notifyReaderClosedListeners(throwable);
        }
      }
    } else if (rc < 0) {
      throw new IllegalStateException("too many decRef calls: refCount is " + rc + " after decrement");
    }
  }

  /** @throws AlreadyClosedException if this IndexReader is closed */
  protected ensureOpen(): void {
    if (this.refCount <= 0) {
      throw new AlreadyClosedException("this IndexReader is closed");
    }
    if (this.closedByChild) {
      throw new AlreadyClosedException("this IndexReader cannot be used anymore as one of its child readers was closed");
    }
  }

  /** {@inheritDoc} <p>For caching purposes, {@code IndexReader} subclasses are not allowed to implement equals/hashCode, so methods are declared final. */
  equals(obj: unknown): boolean {
    return this === obj;
  }

  /** Retrieve term vectors for this document, or null if term vectors were not indexed. */
  abstract getTermVectors(docID: number): Fields | null;

  /** Retrieve term vector for this document and field, or null if term vectors were not indexed. */
  getTermVector(docID: number, field: string): Terms | null {
    const vectors = this.getTermVectors(docID);
    if (vectors === null) {
      return null;
    }
    return vectors.terms(field);
  }

  /** Returns the number of documents in this index. */
  abstract numDocs(): number;

  /** Returns one greater than the largest possible document number. */
  abstract maxDoc(): number;

  /** Returns the number of deleted documents. */
  numDeletedDocs(): number {
    return this.maxDoc() - this.numDocs();
  }

  /**
   * Expert: visits the fields of a stored document, for custom processing/loading of each field. If you simply want
   * to load all fields, use {@link document(number)}. If you want to load a subset, use
   * {@link DocumentStoredFieldVisitor}.
   */
  document(docID: number, visitor: StoredFieldVisitor): void;
  /** Returns the stored fields of the <code>n</code><sup>th</sup> Document in this index (only the named fields when given). */
  document(docID: number, fieldsToLoad?: Iterable<string>): Document;
  document(docID: number, arg?: StoredFieldVisitor | Iterable<string>): Document | void {
    if (arg !== undefined && typeof (arg as StoredFieldVisitor).needsField === "function") {
      this.documentVisit(docID, arg as StoredFieldVisitor);
      return;
    }
    const visitor = new DocumentStoredFieldVisitor(arg as Iterable<string> | undefined);
    this.documentVisit(docID, visitor);
    return visitor.getDocument();
  }

  /** The abstract Java {@code document(int, StoredFieldVisitor)}. */
  protected abstract documentVisit(docID: number, visitor: StoredFieldVisitor): void;

  /** Returns true if any documents have been deleted. Implementers should consider overriding this method if {@link maxDoc} or {@link numDocs} are not constant-time operations. */
  hasDeletions(): boolean {
    return this.numDeletedDocs() > 0;
  }

  /** Closes files associated with this index. Also saves any new deletions to disk. No other methods should be called after this has been called. */
  close(): void {
    if (!this.closed) {
      this.decRef();
      this.closed = true;
    }
  }

  /** Implements close. */
  protected abstract doClose(): void;

  /** Expert: Returns the root {@link IndexReaderContext} for this {@link IndexReader}'s sub-reader tree. */
  abstract getContext(): IndexReaderContext;

  /** Returns the reader's leaves, or itself if this reader is atomic. This is a convenience method calling {@code this.getContext().leaves()}. */
  leaves(): readonly LeafReaderContext[] {
    return this.getContext().leaves();
  }

  /** Expert: Returns a key for this IndexReader, so FieldCache/CachingWrapperFilter can find it again. */
  getCoreCacheKey(): object {
    // Don't call ensureOpen since FC calls this (to evict) on close
    return this;
  }

  /** Expert: Returns a key for this IndexReader that also includes deletions, so FieldCache/CachingWrapperFilter can find it again. */
  getCombinedCoreAndDeletesKey(): object {
    // Don't call ensureOpen since FC calls this (to evict) on close
    return this;
  }

  /** Returns the number of documents containing the <code>term</code>. This method returns 0 if the term or field does not exist. */
  abstract docFreq(term: Term): number;

  /** Returns the total number of occurrences of {@code term} across all documents (the sum of the freq() for each doc that has this term), or -1 if freqs were not indexed. */
  abstract totalTermFreq(term: Term): number;

  /** Returns the sum of {@link TermsEnum.docFreq} for all terms in this field, or 0 if the field does not exist, or -1 if statistics were not indexed. */
  abstract getSumDocFreq(field: string): number;

  /** Returns the number of documents that have at least one term for this field, or 0 if the field does not exist, or -1 if statistics were not indexed. */
  abstract getDocCount(field: string): number;

  /** Returns the sum of {@link TermsEnum.totalTermFreq} for all terms in this field, or 0 if the field does not exist, or -1 if statistics were not indexed. */
  abstract getSumTotalTermFreq(field: string): number;
}

