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

// Port of org.apache.lucene.index.SegmentDocValuesProducer (Lucene 5.2.1).
// JVM-measured constants: shallowSizeOfInstance(SegmentDocValuesProducer)=24, shallowSizeOfInstance(Long)=24.

import { DocValuesProducer } from "../codecs/DocValuesProducer.js";
import { UnsupportedOperationException } from "../errors.js";
import type { Directory } from "../store/Directory.js";
import type { Accountable } from "../util/Accountable.js";
import { Accountables } from "../util/Accountables.js";
import { lassert } from "../util/assertions.js";
import type { Bits } from "../util/Bits.js";
import { Version } from "../util/Version.js";
import type { BinaryDocValues } from "./BinaryDocValues.js";
import { DocValuesType } from "./DocValuesType.js";
import type { FieldInfo } from "./FieldInfo.js";
import { FieldInfos } from "./FieldInfos.js";
import type { NumericDocValues } from "./NumericDocValues.js";
import type { SegmentCommitInfo } from "./SegmentCommitInfo.js";
import type { SegmentDocValues } from "./SegmentDocValues.js";
import type { SortedDocValues } from "./SortedDocValues.js";
import type { SortedNumericDocValues } from "./SortedNumericDocValues.js";
import type { SortedSetDocValues } from "./SortedSetDocValues.js";

const LONG_RAM_BYTES_USED = 24;
const BASE_RAM_BYTES_USED = 24;
const NUM_BYTES_OBJECT_REF = 4;

/** Encapsulates multiple producers when there are docvalues updates as one producer */
// TODO: try to clean up close? no-op?
// TODO: add shared base class (also used by per-field-pf?) to allow "punching thru" to low level producer?
export class SegmentDocValuesProducer extends DocValuesProducer {
  /** @internal package-private in Java */
  readonly dvProducersByField = new Map<string, DocValuesProducer>();
  /** @internal package-private in Java (identity set) */
  readonly dvProducers = new Set<DocValuesProducer>();
  /** @internal package-private in Java */
  readonly dvGens: number[] = [];

  /** @internal package-private in Java */
  constructor(si: SegmentCommitInfo, dir: Directory, coreInfos: FieldInfos, allInfos: FieldInfos, segDocValues: SegmentDocValues) {
    super();
    let success = false;
    try {
      const ver = si.info.getVersion();
      if (ver !== null && ver.onOrAfter(Version.LUCENE_4_9_0)) {
        let baseProducer: DocValuesProducer | null = null;
        for (const fi of allInfos) {
          if (fi.getDocValuesType() === DocValuesType.NONE) {
            continue;
          }
          const docValuesGen = fi.getDocValuesGen();
          if (docValuesGen === -1) {
            if (baseProducer === null) {
              // the base producer gets the original fieldinfos it wrote
              baseProducer = segDocValues.getDocValuesProducer(docValuesGen, si, dir, coreInfos);
              this.dvGens.push(docValuesGen);
              this.dvProducers.add(baseProducer);
            }
            this.dvProducersByField.set(fi.name, baseProducer);
          } else {
            lassert(() => !this.dvGens.includes(docValuesGen));
            // otherwise, producer sees only the one fieldinfo it wrote
            const dvp = segDocValues.getDocValuesProducer(docValuesGen, si, dir, new FieldInfos([fi]));
            this.dvGens.push(docValuesGen);
            this.dvProducers.add(dvp);
            this.dvProducersByField.set(fi.name, dvp);
          }
        }
      } else {
        // For pre-4.9 indexes, especially with doc-values updates, multiple FieldInfos could belong to the same dvGen.
        // Therefore need to make sure we initialize each DocValuesProducer once per gen.
        const genInfos = new Map<number, FieldInfo[]>();
        for (const fi of allInfos) {
          if (fi.getDocValuesType() === DocValuesType.NONE) {
            continue;
          }
          let genFieldInfos = genInfos.get(fi.getDocValuesGen());
          if (genFieldInfos === undefined) {
            genFieldInfos = [];
            genInfos.set(fi.getDocValuesGen(), genFieldInfos);
          }
          genFieldInfos.push(fi);
        }

        for (const [docValuesGen, infos] of genInfos) {
          let dvp: DocValuesProducer;
          if (docValuesGen === -1) {
            // we need to send all FieldInfos to gen=-1, but later we need to record the DVP only for the "true" gen=-1 fields (not updated)
            dvp = segDocValues.getDocValuesProducer(docValuesGen, si, dir, coreInfos);
          } else {
            dvp = segDocValues.getDocValuesProducer(docValuesGen, si, dir, new FieldInfos(infos));
          }
          this.dvGens.push(docValuesGen);
          this.dvProducers.add(dvp);
          for (const fi of infos) {
            this.dvProducersByField.set(fi.name, dvp);
          }
        }
      }
      success = true;
    } finally {
      if (!success) {
        try {
          segDocValues.decRef(this.dvGens);
        } catch {
          // Ignore so we keep throwing first exception
        }
      }
    }
  }

  getNumeric(field: FieldInfo): NumericDocValues {
    const dvProducer = this.dvProducersByField.get(field.name);
    lassert(() => dvProducer !== undefined);
    return dvProducer!.getNumeric(field);
  }

  getBinary(field: FieldInfo): BinaryDocValues {
    const dvProducer = this.dvProducersByField.get(field.name);
    lassert(() => dvProducer !== undefined);
    return dvProducer!.getBinary(field);
  }

  getSorted(field: FieldInfo): SortedDocValues {
    const dvProducer = this.dvProducersByField.get(field.name);
    lassert(() => dvProducer !== undefined);
    return dvProducer!.getSorted(field);
  }

  getSortedNumeric(field: FieldInfo): SortedNumericDocValues {
    const dvProducer = this.dvProducersByField.get(field.name);
    lassert(() => dvProducer !== undefined);
    return dvProducer!.getSortedNumeric(field);
  }

  getSortedSet(field: FieldInfo): SortedSetDocValues {
    const dvProducer = this.dvProducersByField.get(field.name);
    lassert(() => dvProducer !== undefined);
    return dvProducer!.getSortedSet(field);
  }

  getDocsWithField(field: FieldInfo): Bits {
    const dvProducer = this.dvProducersByField.get(field.name);
    lassert(() => dvProducer !== undefined);
    return dvProducer!.getDocsWithField(field);
  }

  checkIntegrity(): void {
    for (const producer of this.dvProducers) {
      producer.checkIntegrity();
    }
  }

  close(): void {
    throw new UnsupportedOperationException(); // there is separate ref tracking
  }

  ramBytesUsed(): number {
    let ramBytesUsed = BASE_RAM_BYTES_USED;
    ramBytesUsed += this.dvGens.length * LONG_RAM_BYTES_USED;
    ramBytesUsed += this.dvProducers.size * NUM_BYTES_OBJECT_REF;
    ramBytesUsed += this.dvProducersByField.size * 2 * NUM_BYTES_OBJECT_REF;
    for (const producer of this.dvProducers) {
      ramBytesUsed += producer.ramBytesUsed();
    }
    return ramBytesUsed;
  }

  getChildResources(): readonly Accountable[] {
    const resources: Accountable[] = [];
    for (const producer of this.dvProducers) {
      resources.push(Accountables.namedAccountable("delegate", producer));
    }
    return resources;
  }

  override toString(): string {
    return "SegmentDocValuesProducer(producers=" + this.dvProducers.size + ")";
  }
}
