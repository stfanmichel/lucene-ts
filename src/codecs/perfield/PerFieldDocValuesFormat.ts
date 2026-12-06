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

// Port of org.apache.lucene.codecs.perfield.PerFieldDocValuesFormat (Lucene 5.2.1) -- READ SIDE.
// Deviation: the write side (FieldsWriter / fieldsConsumer) is not ported; the Java TreeMap/HashMap are Maps (the outputs
// that depend on iteration order, namedAccountables, are sorted anyway).

import { IllegalStateException, UnsupportedOperationException } from "../../errors.js";
import type { BinaryDocValues } from "../../index/BinaryDocValues.js";
import { DocValuesType } from "../../index/DocValuesType.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { NumericDocValues } from "../../index/NumericDocValues.js";
import { SegmentReadState } from "../../index/SegmentReadState.js";
import type { SortedDocValues } from "../../index/SortedDocValues.js";
import type { SortedNumericDocValues } from "../../index/SortedNumericDocValues.js";
import type { SortedSetDocValues } from "../../index/SortedSetDocValues.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { lassert } from "../../util/assertions.js";
import type { Bits } from "../../util/Bits.js";
import { IOUtils } from "../../util/IOUtils.js";
import { DocValuesFormat } from "../DocValuesFormat.js";
import { DocValuesProducer } from "../DocValuesProducer.js";

/**
 * Enables per field docvalues support.
 * <p>Note, when extending this class, the name ({@link getName}) is written into the index. In order for the field to
 * be read, the name must resolve to your implementation via {@link DocValuesFormat.forName}.</p>
 * @lucene.experimental
 */
export abstract class PerFieldDocValuesFormat extends DocValuesFormat {
  /** Name of this {@link DocValuesFormat}. */
  static readonly PER_FIELD_NAME = "PerFieldDV40";

  /** {@link FieldInfo} attribute name used to store the format name for each field. */
  static readonly PER_FIELD_FORMAT_KEY = "PerFieldDocValuesFormat.format";

  /** {@link FieldInfo} attribute name used to store the segment suffix name for each field. */
  static readonly PER_FIELD_SUFFIX_KEY = "PerFieldDocValuesFormat.suffix";

  /** Sole constructor. */
  constructor() {
    super(PerFieldDocValuesFormat.PER_FIELD_NAME);
  }

  fieldsConsumer(_state?: unknown): never {
    throw new UnsupportedOperationException("writing doc values is not ported (read-first port)");
  }

  /** @internal */
  static getSuffix(formatName: string, suffix: string): string {
    return formatName + "_" + suffix;
  }

  /** @internal */
  static getFullSegmentSuffix(outerSegmentSuffix: string, segmentSuffix: string): string {
    if (outerSegmentSuffix.length === 0) {
      return segmentSuffix;
    } else {
      return outerSegmentSuffix + "_" + segmentSuffix;
    }
  }

  fieldsProducer(state: SegmentReadState): DocValuesProducer {
    return new PerFieldDocValuesReader(state);
  }

  /**
   * Returns the doc values format that should be used for writing new segments of <code>field</code>.
   * <p>The field to format mapping is written to the index, so this method is only invoked when writing, not when reading.</p>
   */
  abstract getDocValuesFormatForField(field: string): DocValuesFormat;
}

class PerFieldDocValuesReader extends DocValuesProducer {
  private readonly fields = new Map<string, DocValuesProducer>();
  private readonly formats = new Map<string, DocValuesProducer>();

  // clone for merge
  constructor(other: PerFieldDocValuesReader);
  constructor(readState: SegmentReadState);
  constructor(arg: PerFieldDocValuesReader | SegmentReadState) {
    super();
    if (arg instanceof PerFieldDocValuesReader) {
      const other = arg;
      const oldToNew = new Map<DocValuesProducer, DocValuesProducer>();
      // First clone all formats
      for (const [key, value] of other.formats) {
        const values = value.getMergeInstance();
        this.formats.set(key, values);
        oldToNew.set(value, values);
      }

      // Then rebuild fields:
      for (const [key, value] of other.fields) {
        const producer = oldToNew.get(value);
        lassert(() => producer !== undefined);
        this.fields.set(key, producer!);
      }
      return;
    }
    const readState = arg;
    // Init each unique format:
    let success = false;
    try {
      // Read field name -> format name
      for (const fi of readState.fieldInfos as Iterable<FieldInfo>) {
        if (fi.getDocValuesType() !== DocValuesType.NONE) {
          const fieldName = fi.name;
          const formatName = fi.getAttribute(PerFieldDocValuesFormat.PER_FIELD_FORMAT_KEY);
          if (formatName !== null) {
            // null formatName means the field is in fieldInfos, but has no docvalues!
            const suffix = fi.getAttribute(PerFieldDocValuesFormat.PER_FIELD_SUFFIX_KEY);
            if (suffix === null) {
              throw new IllegalStateException("missing attribute: " + PerFieldDocValuesFormat.PER_FIELD_SUFFIX_KEY + " for field: " + fieldName);
            }
            const format = DocValuesFormat.forName(formatName);
            const segmentSuffix = PerFieldDocValuesFormat.getFullSegmentSuffix(readState.segmentSuffix, PerFieldDocValuesFormat.getSuffix(formatName, suffix));
            if (!this.formats.has(segmentSuffix)) {
              this.formats.set(segmentSuffix, format.fieldsProducer(new SegmentReadState(readState, segmentSuffix)));
            }
            this.fields.set(fieldName, this.formats.get(segmentSuffix)!);
          }
        }
      }
      success = true;
    } finally {
      if (!success) {
        IOUtils.closeWhileHandlingException([...this.formats.values()]);
      }
    }
  }

  getNumeric(field: FieldInfo): NumericDocValues {
    const producer = this.fields.get(field.name);
    return (producer === undefined ? null : producer.getNumeric(field)) as NumericDocValues;
  }

  getBinary(field: FieldInfo): BinaryDocValues {
    const producer = this.fields.get(field.name);
    return (producer === undefined ? null : producer.getBinary(field)) as BinaryDocValues;
  }

  getSorted(field: FieldInfo): SortedDocValues {
    const producer = this.fields.get(field.name);
    return (producer === undefined ? null : producer.getSorted(field)) as SortedDocValues;
  }

  getSortedNumeric(field: FieldInfo): SortedNumericDocValues {
    const producer = this.fields.get(field.name);
    return (producer === undefined ? null : producer.getSortedNumeric(field)) as SortedNumericDocValues;
  }

  getSortedSet(field: FieldInfo): SortedSetDocValues {
    const producer = this.fields.get(field.name);
    return (producer === undefined ? null : producer.getSortedSet(field)) as SortedSetDocValues;
  }

  getDocsWithField(field: FieldInfo): Bits {
    const producer = this.fields.get(field.name);
    return (producer === undefined ? null : producer.getDocsWithField(field)) as Bits;
  }

  close(): void {
    IOUtils.close([...this.formats.values()]);
  }

  ramBytesUsed(): number {
    let size = 0;
    for (const [key, value] of this.formats) {
      size += key.length * 2 + value.ramBytesUsed(); // NUM_BYTES_CHAR = 2
    }
    return size;
  }

  getChildResources(): readonly Accountable[] {
    return Accountables.namedAccountables("format", this.formats);
  }

  checkIntegrity(): void {
    for (const format of this.formats.values()) {
      format.checkIntegrity();
    }
  }

  override getMergeInstance(): DocValuesProducer {
    return new PerFieldDocValuesReader(this);
  }

  override toString(): string {
    return "PerFieldDocValues(formats=" + this.formats.size + ")";
  }
}
