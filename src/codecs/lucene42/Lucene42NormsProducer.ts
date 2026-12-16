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

// Port of org.apache.lucene.codecs.lucene42.Lucene42NormsProducer (Lucene 5.2.1 backward-codecs).
// JVM-measured shallowSizeOfInstance = 16 (it only wraps a Lucene42DocValuesProducer).

import { DocValues } from "../../index/DocValues.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import type { NumericDocValues } from "../../index/NumericDocValues.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import type { Accountable } from "../../util/Accountable.js";
import type { DocValuesProducer } from "../DocValuesProducer.js";
import { NormsProducer } from "../NormsProducer.js";
import { UndeadNormsProducer } from "../UndeadNormsProducer.js";
import { Lucene42DocValuesProducer } from "./Lucene42DocValuesProducer.js";

/**
 * Reader for 4.2 norms
 * @deprecated Only for reading old 4.x segments
 */
export class Lucene42NormsProducer extends NormsProducer {
  private readonly impl: DocValuesProducer;

  // clone for merge
  constructor(impl: DocValuesProducer);
  constructor(state: SegmentReadState, dataCodec: string, dataExtension: string, metaCodec: string, metaExtension: string);
  constructor(a: DocValuesProducer | SegmentReadState, dataCodec?: string, dataExtension?: string, metaCodec?: string, metaExtension?: string) {
    super();
    if (dataCodec === undefined) {
      this.impl = (a as DocValuesProducer).getMergeInstance();
    } else {
      this.impl = new Lucene42DocValuesProducer(a as SegmentReadState, dataCodec, dataExtension!, metaCodec!, metaExtension!);
    }
  }

  getNorms(field: FieldInfo): NumericDocValues {
    if (UndeadNormsProducer.isUndead(field)) {
      // Bring undead norms back to life; this is set in Lucene42FieldInfosFormat, to emulate pre-5.0 undead norms
      return DocValues.emptyNumeric();
    }
    return this.impl.getNumeric(field);
  }

  checkIntegrity(): void {
    this.impl.checkIntegrity();
  }

  ramBytesUsed(): number {
    return this.impl.ramBytesUsed();
  }

  getChildResources(): readonly Accountable[] {
    return this.impl.getChildResources();
  }

  close(): void {
    this.impl.close();
  }

  override getMergeInstance(): NormsProducer {
    return new Lucene42NormsProducer(this.impl);
  }

  override toString(): string {
    return "Lucene42NormsProducer(" + String(this.impl) + ")";
  }
}
