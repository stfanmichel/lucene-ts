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

// Port of org.apache.lucene.index.LeafReader (Lucene 5.2.1).
// Deviations: deprecated termDocsEnum/termPositionsEnum are not ported; frequencies/sums are numbers.

import type { Bits } from "../util/Bits.js";
import type { BinaryDocValues } from "./BinaryDocValues.js";
import type { FieldInfos } from "./FieldInfos.js";
import type { Fields } from "./Fields.js";
import { IndexReader, type ReaderClosedListener } from "./IndexReader.js";
import { LeafReaderContext } from "./LeafReaderContext.js";
import type { NumericDocValues } from "./NumericDocValues.js";
import { PostingsEnum } from "./PostingsEnum.js";
import type { SortedDocValues } from "./SortedDocValues.js";
import type { SortedNumericDocValues } from "./SortedNumericDocValues.js";
import type { SortedSetDocValues } from "./SortedSetDocValues.js";
import type { Term } from "./Term.js";
import type { Terms } from "./Terms.js";
import { lassert } from "../util/assertions.js";

/** A custom listener that's invoked when the IndexReader is closed. @lucene.internal */
export interface CoreClosedListener {
  /** Invoked when the shared core of the original {@code SegmentReader} has closed. */
  onClose(ownerCoreCacheKey: object): void;
}

class CoreClosedListenerWrapper implements ReaderClosedListener {
  readonly listener: CoreClosedListener;
  constructor(listener: CoreClosedListener) {
    this.listener = listener;
  }
  onClose(reader: IndexReader): void {
    this.listener.onClose(reader.getCoreCacheKey());
  }
}

/**
 * {@code LeafReader} is an abstract class, providing an interface for accessing an index. Search of an index is done
 * entirely through this abstract interface. IndexReaders implemented by this subclass do not consist of several
 * sub-readers, they are atomic. They support retrieval of stored fields, doc values, terms, and postings.
 */
export abstract class LeafReader extends IndexReader {
  private readonly readerContext = new LeafReaderContext(this);

  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {
    super();
  }

  getContext(): LeafReaderContext {
    this.ensureOpen();
    return this.readerContext;
  }

  // Java wrappers are compared with equals(); here the wrapper of a listener is found through this registry.
  private static readonly wrappers = new WeakMap<IndexReader, Map<CoreClosedListener, CoreClosedListenerWrapper>>();

  /** Expert: wraps the given listener as a ReaderClosedListener on {@code reader}. @internal protected in Java */
  protected static addCoreClosedListenerAsReaderClosedListener(reader: IndexReader, listener: CoreClosedListener): void {
    let m = LeafReader.wrappers.get(reader);
    if (m === undefined) {
      m = new Map();
      LeafReader.wrappers.set(reader, m);
    }
    if (!m.has(listener)) {
      const w = new CoreClosedListenerWrapper(listener);
      m.set(listener, w);
      reader.addReaderClosedListener(w);
    }
  }

  /** Expert: removes a listener added with {@link addCoreClosedListenerAsReaderClosedListener}. @internal protected in Java */
  protected static removeCoreClosedListenerAsReaderClosedListener(reader: IndexReader, listener: CoreClosedListener): void {
    const m = LeafReader.wrappers.get(reader);
    const w = m?.get(listener);
    if (w !== undefined) {
      m!.delete(listener);
      reader.removeReaderClosedListener(w);
    }
  }

  /** Called when the shared core for this {@link LeafReader} is closed. @lucene.internal */
  abstract addCoreClosedListener(listener: CoreClosedListener): void;

  /** Removes a {@link CoreClosedListener} from this reader. @lucene.internal */
  abstract removeCoreClosedListener(listener: CoreClosedListener): void;

  /** Returns {@link Fields} for this reader. This method will not return null. */
  abstract fields(): Fields;

  docFreq(term: Term): number {
    const terms = this.terms(term.field());
    if (terms === null) {
      return 0;
    }
    const termsEnum = terms.iterator();
    if (termsEnum.seekExact(term.bytes())) {
      return termsEnum.docFreq();
    } else {
      return 0;
    }
  }

  totalTermFreq(term: Term): number {
    const terms = this.terms(term.field());
    if (terms === null) {
      return 0;
    }
    const termsEnum = terms.iterator();
    if (termsEnum.seekExact(term.bytes())) {
      return termsEnum.totalTermFreq();
    } else {
      return 0;
    }
  }

  getSumDocFreq(field: string): number {
    const terms = this.terms(field);
    if (terms === null) {
      return 0;
    }
    return terms.getSumDocFreq();
  }

  getDocCount(field: string): number {
    const terms = this.terms(field);
    if (terms === null) {
      return 0;
    }
    return terms.getDocCount();
  }

  getSumTotalTermFreq(field: string): number {
    const terms = this.terms(field);
    if (terms === null) {
      return 0;
    }
    return terms.getSumTotalTermFreq();
  }

  /** This may return null if the field does not exist. */
  terms(field: string): Terms | null {
    return this.fields().terms(field);
  }

  /**
   * Returns {@link PostingsEnum} for the specified term (with the given flags, default {@link PostingsEnum.FREQS}).
   * This will return null if either the field or term does not exist.
   */
  postings(term: Term, flags: number = PostingsEnum.FREQS): PostingsEnum | null {
    lassert(() => term.field() !== null);
    lassert(() => term.bytes() !== null);
    const terms = this.terms(term.field());
    if (terms !== null) {
      const termsEnum = terms.iterator();
      if (termsEnum.seekExact(term.bytes())) {
        return termsEnum.postings(this.getLiveDocs(), null, flags);
      }
    }
    return null;
  }

  /** Returns {@link NumericDocValues} for this field, or null if no numeric doc values were indexed for this field. */
  abstract getNumericDocValues(field: string): NumericDocValues | null;

  /** Returns {@link BinaryDocValues} for this field, or null if no binary doc values were indexed for this field. */
  abstract getBinaryDocValues(field: string): BinaryDocValues | null;

  /** Returns {@link SortedDocValues} for this field, or null if no {@link SortedDocValues} were indexed for this field. */
  abstract getSortedDocValues(field: string): SortedDocValues | null;

  /** Returns {@link SortedNumericDocValues} for this field, or null if no {@link SortedNumericDocValues} were indexed for this field. */
  abstract getSortedNumericDocValues(field: string): SortedNumericDocValues | null;

  /** Returns {@link SortedSetDocValues} for this field, or null if no {@link SortedSetDocValues} were indexed for this field. */
  abstract getSortedSetDocValues(field: string): SortedSetDocValues | null;

  /** Returns a {@link Bits} at the size of <code>reader.maxDoc()</code>, with turned on bits for each docid that does have a value for this field, or null if no DocValues were indexed for this field. */
  abstract getDocsWithField(field: string): Bits | null;

  /** Returns {@link NumericDocValues} representing norms for this field, or null if no {@link NumericDocValues} were indexed. */
  abstract getNormValues(field: string): NumericDocValues | null;

  /** Get the {@link FieldInfos} describing all fields in this reader. */
  abstract getFieldInfos(): FieldInfos;

  /** Returns the {@link Bits} representing live (not deleted) docs. A set bit indicates the doc ID has not been deleted. If this method returns null it means there are no deleted documents. */
  abstract getLiveDocs(): Bits | null;

  /** Checks consistency of this reader. @lucene.internal */
  abstract checkIntegrity(): void;
}
