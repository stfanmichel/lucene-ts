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

// Port of org.apache.lucene.codecs.lucene40.Lucene40NormsReader (Lucene 5.2.1 backward-codecs).
// JVM-measured shallowSizeOfInstance = 16 (it only wraps a Lucene40DocValuesReader).

import { DocValues } from "../../index/DocValues.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { NumericDocValues } from "../../index/NumericDocValues.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import type { Accountable } from "../../util/Accountable.js";
import type { DocValuesProducer } from "../DocValuesProducer.js";
import { NormsProducer } from "../NormsProducer.js";
import { UndeadNormsProducer } from "../UndeadNormsProducer.js";
import { Lucene40DocValuesReader } from "./Lucene40DocValuesReader.js";
import { Lucene40FieldInfosFormat } from "./Lucene40FieldInfosFormat.js";

/**
 * Reads 4.0/4.1 norms.
 * @deprecated Only for reading old 4.0 and 4.1 segments
 */
export class Lucene40NormsReader extends NormsProducer {
  private readonly impl: DocValuesProducer;

  // clone for merge
  constructor(impl: DocValuesProducer);
  constructor(state: SegmentReadState, filename: string);
  constructor(a: DocValuesProducer | SegmentReadState, filename?: string) {
    super();
    if (filename === undefined) {
      this.impl = (a as DocValuesProducer).getMergeInstance();
    } else {
      this.impl = new Lucene40DocValuesReader(a as SegmentReadState, filename, Lucene40FieldInfosFormat.LEGACY_NORM_TYPE_KEY);
    }
  }

  getNorms(field: FieldInfo): NumericDocValues {
    if (UndeadNormsProducer.isUndead(field)) {
      // Bring undead norms back to life; this is set in Lucene40FieldInfosFormat, to emulate pre-5.0 undead norms
      return DocValues.emptyNumeric();
    }
    return this.impl.getNumeric(field);
  }

  close(): void {
    this.impl.close();
  }

  ramBytesUsed(): number {
    return this.impl.ramBytesUsed();
  }

  getChildResources(): readonly Accountable[] {
    return this.impl.getChildResources();
  }

  checkIntegrity(): void {
    this.impl.checkIntegrity();
  }

  override getMergeInstance(): NormsProducer {
    return new Lucene40NormsReader(this.impl);
  }

  override toString(): string {
    return "Lucene40NormsReader(" + String(this.impl) + ")";
  }
}
