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

// Port of org.apache.lucene.codecs.perfield.PerFieldPostingsFormat (Lucene 5.2.1) -- READ SIDE.
// Deviation: the write side (FieldsWriter / fieldsConsumer) is not ported; the Java TreeMap/HashMap are Maps (the
// outputs that depend on iteration order, namedAccountables, are sorted anyway); BASE_RAM_BYTES_USED of FieldsReader is
// the JVM-measured shallow size (24).

import { IllegalStateException, UnsupportedOperationException } from "../../errors.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import { SegmentReadState } from "../../index/SegmentReadState.js";
import type { Terms } from "../../index/Terms.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { lassert } from "../../util/assertions.js";
import { IOUtils } from "../../util/IOUtils.js";
import { FieldsProducer } from "../FieldsProducer.js";
import { PostingsFormat } from "../PostingsFormat.js";

/**
 * Enables per field postings support.
 * <p>Note, when extending this class, the name ({@link getName}) is written into the index. In order for the field to
 * be read, the name must resolve to your implementation via {@link PostingsFormat.forName}.</p>
 * @lucene.experimental
 */
export abstract class PerFieldPostingsFormat extends PostingsFormat {
  /** Name of this {@link PostingsFormat}. */
  static readonly PER_FIELD_NAME = "PerField40";

  /** {@link FieldInfo} attribute name used to store the format name for each field. */
  static readonly PER_FIELD_FORMAT_KEY = "PerFieldPostingsFormat.format";

  /** {@link FieldInfo} attribute name used to store the segment suffix name for each field. */
  static readonly PER_FIELD_SUFFIX_KEY = "PerFieldPostingsFormat.suffix";

  /** Sole constructor. */
  protected constructor() {
    super(PerFieldPostingsFormat.PER_FIELD_NAME);
  }

  /** @internal */
  static getSuffix(formatName: string, suffix: string): string {
    return formatName + "_" + suffix;
  }

  fieldsConsumer(_state: unknown): never {
    throw new UnsupportedOperationException("writing postings is not ported (read-first port)");
  }

  fieldsProducer(state: SegmentReadState): FieldsProducer {
    return new PerFieldFieldsReader(state);
  }

  /**
   * Returns the postings format that should be used for writing new segments of <code>field</code>.
   * <p>The field to format mapping is written to the index, so this method is only invoked when writing, not when reading.</p>
   */
  abstract getPostingsFormatForField(field: string): PostingsFormat;
}

class PerFieldFieldsReader extends FieldsProducer {
  private static readonly BASE_RAM_BYTES_USED = 24;

  private readonly fields = new Map<string, FieldsProducer>();
  private readonly formats = new Map<string, FieldsProducer>();
  private readonly segment: string;

  constructor(other: PerFieldFieldsReader);
  constructor(readState: SegmentReadState);
  constructor(arg: PerFieldFieldsReader | SegmentReadState) {
    super();
    if (arg instanceof PerFieldFieldsReader) {
      const other = arg;
      // Copy the map of formats, using the merge instances:
      const oldToNew = new Map<FieldsProducer, FieldsProducer>();
      for (const [key, value] of other.formats) {
        const values = value.getMergeInstance();
        this.formats.set(key, values);
        oldToNew.set(value, values);
      }
      for (const [key, value] of other.fields) {
        const producer = oldToNew.get(value);
        lassert(() => producer !== undefined);
        this.fields.set(key, producer!);
      }
      this.segment = other.segment;
      return;
    }
    const readState = arg;
    // Read _X.per and init each format:
    let success = false;
    try {
      // Read field name -> format name
      for (const fi of readState.fieldInfos as Iterable<FieldInfo>) {
        if (fi.getIndexOptions() !== IndexOptions.NONE) {
          const fieldName = fi.name;
          const formatName = fi.getAttribute(PerFieldPostingsFormat.PER_FIELD_FORMAT_KEY);
          if (formatName !== null) {
            // null formatName means the field is in fieldInfos, but has no postings!
            const suffix = fi.getAttribute(PerFieldPostingsFormat.PER_FIELD_SUFFIX_KEY);
            if (suffix === null) {
              throw new IllegalStateException("missing attribute: " + PerFieldPostingsFormat.PER_FIELD_SUFFIX_KEY + " for field: " + fieldName);
            }
            const format = PostingsFormat.forName(formatName);
            const segmentSuffix = PerFieldPostingsFormat.getSuffix(formatName, suffix);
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

    this.segment = readState.segmentInfo.name;
  }

  [Symbol.iterator](): Iterator<string> {
    // TreeMap key order = String.compareTo order
    return Array.from(this.fields.keys()).sort()[Symbol.iterator]();
  }

  terms(field: string): Terms | null {
    const fieldsProducer = this.fields.get(field);
    return fieldsProducer === undefined ? null : fieldsProducer.terms(field);
  }

  size(): number {
    return this.fields.size;
  }

  close(): void {
    IOUtils.close([...this.formats.values()]);
  }

  ramBytesUsed(): number {
    let ramBytesUsed = PerFieldFieldsReader.BASE_RAM_BYTES_USED;
    ramBytesUsed += this.fields.size * 2 * 4; // 2 * NUM_BYTES_OBJECT_REF
    ramBytesUsed += this.formats.size * 2 * 4;
    for (const entry of this.formats.values()) {
      ramBytesUsed += entry.ramBytesUsed();
    }
    return ramBytesUsed;
  }

  getChildResources(): readonly Accountable[] {
    return Accountables.namedAccountables("format", this.formats);
  }

  checkIntegrity(): void {
    for (const producer of this.formats.values()) {
      producer.checkIntegrity();
    }
  }

  override getMergeInstance(): FieldsProducer {
    return new PerFieldFieldsReader(this);
  }

  override toString(): string {
    return "PerFieldPostings(segment=" + this.segment + " formats=" + this.formats.size + ")";
  }
}
