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

// Port of org.apache.lucene.index.CodecReader (Lucene 5.2.1).
// Deviations: CloseableThreadLocal is a single slot (single-threaded runtime); the final document(...) override is
// the documentVisit hook (see IndexReader).

import type { DocValuesProducer } from "../codecs/DocValuesProducer.js";
import type { FieldsProducer } from "../codecs/FieldsProducer.js";
import type { NormsProducer } from "../codecs/NormsProducer.js";
import type { StoredFieldsReader } from "../codecs/StoredFieldsReader.js";
import type { TermVectorsReader } from "../codecs/TermVectorsReader.js";
import { IndexOutOfBoundsException } from "../errors.js";
import type { Accountable } from "../util/Accountable.js";
import { Accountables } from "../util/Accountables.js";
import type { Bits } from "../util/Bits.js";
import { CloseableThreadLocal } from "../util/CloseableThreadLocal.js";
import { IOUtils } from "../util/IOUtils.js";
import { BinaryDocValues } from "./BinaryDocValues.js";
import { DocValuesType } from "./DocValuesType.js";
import type { FieldInfo } from "./FieldInfo.js";
import type { Fields } from "./Fields.js";
import { LeafReader } from "./LeafReader.js";
import { NumericDocValues } from "./NumericDocValues.js";
import { SortedDocValues } from "./SortedDocValues.js";
import { SortedNumericDocValues } from "./SortedNumericDocValues.js";
import { SortedSetDocValues } from "./SortedSetDocValues.js";
import type { StoredFieldVisitor } from "./StoredFieldVisitor.js";

/** LeafReader implemented by codec APIs. */
export abstract class CodecReader extends LeafReader implements Accountable {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {
    super();
  }

  /** Expert: retrieve thread-private StoredFieldsReader. @lucene.internal */
  abstract getFieldsReader(): StoredFieldsReader;

  /** Expert: retrieve thread-private TermVectorsReader. @lucene.internal */
  abstract getTermVectorsReader(): TermVectorsReader | null;

  /** Expert: retrieve underlying NormsProducer. @lucene.internal */
  abstract getNormsReader(): NormsProducer | null;

  /** Expert: retrieve underlying DocValuesProducer. @lucene.internal */
  abstract getDocValuesReader(): DocValuesProducer | null;

  /** Expert: retrieve underlying FieldsProducer. @lucene.internal */
  abstract getPostingsReader(): FieldsProducer;

  protected documentVisit(docID: number, visitor: StoredFieldVisitor): void {
    this.checkBounds(docID);
    this.getFieldsReader().visitDocument(docID, visitor);
  }

  getTermVectors(docID: number): Fields | null {
    const termVectorsReader = this.getTermVectorsReader();
    if (termVectorsReader === null) {
      return null;
    }
    this.checkBounds(docID);
    return termVectorsReader.get(docID);
  }

  private checkBounds(docID: number): void {
    if (docID < 0 || docID >= this.maxDoc()) {
      throw new IndexOutOfBoundsException("docID must be >= 0 and < maxDoc=" + this.maxDoc() + " (got docID=" + docID + ")");
    }
  }

  fields(): Fields {
    return this.getPostingsReader();
  }

  // docvalues: per-"thread" caches
  private readonly docValuesLocal = new CloseableThreadLocal<Map<string, unknown>>(() => new Map());
  private readonly docsWithFieldLocal = new CloseableThreadLocal<Map<string, Bits>>(() => new Map());

  // returns the FieldInfo that corresponds to the given field and type, or null if the field does not exist, or not
  // indexed as the requested DocValuesType.
  private getDVField(field: string, type: DocValuesType): FieldInfo | null {
    const fi = this.getFieldInfos().fieldInfo(field);
    if (fi === null) {
      // Field does not exist
      return null;
    }
    if (fi.getDocValuesType() === DocValuesType.NONE) {
      // Field was not indexed with doc values
      return null;
    }
    if (fi.getDocValuesType() !== type) {
      // Field DocValues are different than requested type
      return null;
    }
    return fi;
  }

  getNumericDocValues(field: string): NumericDocValues | null {
    this.ensureOpen();
    const dvFields = this.docValuesLocal.get()!;
    const previous = dvFields.get(field);
    if (previous !== undefined && previous !== null && previous instanceof NumericDocValues) {
      return previous;
    } else {
      const fi = this.getDVField(field, DocValuesType.NUMERIC);
      if (fi === null) {
        return null;
      }
      const dv = this.getDocValuesReader()!.getNumeric(fi);
      dvFields.set(field, dv);
      return dv;
    }
  }

  getDocsWithField(field: string): Bits | null {
    this.ensureOpen();
    const dvFields = this.docsWithFieldLocal.get()!;
    const previous = dvFields.get(field);
    if (previous !== undefined && previous !== null) {
      return previous;
    } else {
      const fi = this.getFieldInfos().fieldInfo(field);
      if (fi === null) {
        // Field does not exist
        return null;
      }
      if (fi.getDocValuesType() === DocValuesType.NONE) {
        // Field was not indexed with doc values
        return null;
      }
      const dv = this.getDocValuesReader()!.getDocsWithField(fi);
      dvFields.set(field, dv);
      return dv;
    }
  }

  getBinaryDocValues(field: string): BinaryDocValues | null {
    this.ensureOpen();
    const fi = this.getDVField(field, DocValuesType.BINARY);
    if (fi === null) {
      return null;
    }

    const dvFields = this.docValuesLocal.get()!;

    let dvs = (dvFields.get(field) ?? null) as BinaryDocValues | null;
    if (dvs === null) {
      dvs = this.getDocValuesReader()!.getBinary(fi);
      dvFields.set(field, dvs);
    }

    return dvs;
  }

  getSortedDocValues(field: string): SortedDocValues | null {
    this.ensureOpen();
    const dvFields = this.docValuesLocal.get()!;
    const previous = dvFields.get(field);
    if (previous !== undefined && previous !== null && previous instanceof SortedDocValues) {
      return previous;
    } else {
      const fi = this.getDVField(field, DocValuesType.SORTED);
      if (fi === null) {
        return null;
      }
      const dv = this.getDocValuesReader()!.getSorted(fi);
      dvFields.set(field, dv);
      return dv;
    }
  }

  getSortedNumericDocValues(field: string): SortedNumericDocValues | null {
    this.ensureOpen();
    const dvFields = this.docValuesLocal.get()!;
    const previous = dvFields.get(field);
    if (previous !== undefined && previous !== null && previous instanceof SortedNumericDocValues) {
      return previous;
    } else {
      const fi = this.getDVField(field, DocValuesType.SORTED_NUMERIC);
      if (fi === null) {
        return null;
      }
      const dv = this.getDocValuesReader()!.getSortedNumeric(fi);
      dvFields.set(field, dv);
      return dv;
    }
  }

  getSortedSetDocValues(field: string): SortedSetDocValues | null {
    this.ensureOpen();
    const dvFields = this.docValuesLocal.get()!;
    const previous = dvFields.get(field);
    if (previous !== undefined && previous !== null && previous instanceof SortedSetDocValues) {
      return previous;
    } else {
      const fi = this.getDVField(field, DocValuesType.SORTED_SET);
      if (fi === null) {
        return null;
      }
      const dv = this.getDocValuesReader()!.getSortedSet(fi);
      dvFields.set(field, dv);
      return dv;
    }
  }

  private readonly normsLocal = new CloseableThreadLocal<Map<string, NumericDocValues>>(() => new Map());

  getNormValues(field: string): NumericDocValues | null {
    this.ensureOpen();
    const normFields = this.normsLocal.get()!;

    let norms = normFields.get(field);
    if (norms !== undefined) {
      return norms;
    } else {
      const fi = this.getFieldInfos().fieldInfo(field);
      if (fi === null || !fi.hasNorms()) {
        // Field does not exist or does not index norms
        return null;
      }
      norms = this.getNormsReader()!.getNorms(fi);
      normFields.set(field, norms);
      return norms;
    }
  }

  protected doClose(): void {
    IOUtils.close(this.docValuesLocal, this.docsWithFieldLocal, this.normsLocal);
  }

  ramBytesUsed(): number {
    this.ensureOpen();

    // terms/postings
    let ramBytesUsed = this.getPostingsReader().ramBytesUsed();

    // norms
    if (this.getNormsReader() !== null) {
      ramBytesUsed += this.getNormsReader()!.ramBytesUsed();
    }

    // docvalues
    if (this.getDocValuesReader() !== null) {
      ramBytesUsed += this.getDocValuesReader()!.ramBytesUsed();
    }

    // stored fields
    if (this.getFieldsReader() !== null) {
      ramBytesUsed += this.getFieldsReader().ramBytesUsed();
    }

    // term vectors
    if (this.getTermVectorsReader() !== null) {
      ramBytesUsed += this.getTermVectorsReader()!.ramBytesUsed();
    }

    return ramBytesUsed;
  }

  getChildResources(): readonly Accountable[] {
    this.ensureOpen();
    const resources: Accountable[] = [];

    // terms/postings
    resources.push(Accountables.namedAccountable("postings", this.getPostingsReader()));

    // norms
    if (this.getNormsReader() !== null) {
      resources.push(Accountables.namedAccountable("norms", this.getNormsReader()!));
    }

    // docvalues
    if (this.getDocValuesReader() !== null) {
      resources.push(Accountables.namedAccountable("docvalues", this.getDocValuesReader()!));
    }

    // stored fields
    if (this.getFieldsReader() !== null) {
      resources.push(Accountables.namedAccountable("stored fields", this.getFieldsReader()));
    }

    // term vectors
    if (this.getTermVectorsReader() !== null) {
      resources.push(Accountables.namedAccountable("term vectors", this.getTermVectorsReader()!));
    }

    return resources;
  }

  checkIntegrity(): void {
    this.ensureOpen();

    // terms/postings
    this.getPostingsReader().checkIntegrity();

    // norms
    if (this.getNormsReader() !== null) {
      this.getNormsReader()!.checkIntegrity();
    }

    // docvalues
    if (this.getDocValuesReader() !== null) {
      this.getDocValuesReader()!.checkIntegrity();
    }

    // stored fields
    if (this.getFieldsReader() !== null) {
      this.getFieldsReader().checkIntegrity();
    }

    // term vectors
    if (this.getTermVectorsReader() !== null) {
      this.getTermVectorsReader()!.checkIntegrity();
    }
  }
}
