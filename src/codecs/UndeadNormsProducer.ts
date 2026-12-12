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
// Port of org.apache.lucene.codecs.UndeadNormsProducer (Lucene 5.2.1, backward-codecs).

import { NormsProducer } from "./NormsProducer.js";
import { DocValues } from "../index/DocValues.js";
import type { FieldInfo } from "../index/FieldInfo.js";
import type { FieldInfos } from "../index/FieldInfos.js";
import type { NumericDocValues } from "../index/NumericDocValues.js";
import type { Accountable } from "../util/Accountable.js";
import { lassert } from "../util/assertions.js";

/**
 * Used only for 4.2 and older indices: emulates the "undead norms" of those formats (fields that were indexed with
 * norms but whose norms were never written).
 * @deprecated Only for reading old segments
 */
export class UndeadNormsProducer extends NormsProducer {
  /** Used to bring undead norms back to life. */
  static readonly LEGACY_UNDEAD_NORMS_KEY = "UndeadNormsProducer.undeadnorms";

  /** Use this instance */
  static readonly INSTANCE: NormsProducer = new UndeadNormsProducer();

  private constructor() {
    super();
  }

  /** Returns true if all indexed fields have undead norms. */
  static isUndeadArmy(fieldInfos: FieldInfos): boolean {
    let everythingIsUndead = true;
    for (const fieldInfo of fieldInfos) {
      if (fieldInfo.hasNorms()) {
        const isUndead = fieldInfo.getAttribute(UndeadNormsProducer.LEGACY_UNDEAD_NORMS_KEY);
        if (isUndead !== null) {
          lassert(() => "true" === isUndead);
        } else {
          everythingIsUndead = false;
        }
      }
    }
    return everythingIsUndead;
  }

  /** Returns true if this field has undead norms. */
  static isUndead(fieldInfo: FieldInfo): boolean {
    const isUndead = fieldInfo.getAttribute(UndeadNormsProducer.LEGACY_UNDEAD_NORMS_KEY);
    if (isUndead !== null) {
      // Bring undead norms back to life; this is set in Lucene40FieldInfosFormat, to emulate pre-5.0 undead norms
      lassert(() => "true" === isUndead);
      return true;
    } else {
      return false;
    }
  }

  /** Call this to note that the field with these attributes has undead norms. */
  static setUndead(attributes: Map<string, string>): void {
    attributes.set(UndeadNormsProducer.LEGACY_UNDEAD_NORMS_KEY, "true");
  }

  getNorms(_field: FieldInfo): NumericDocValues {
    return DocValues.emptyNumeric();
  }

  close(): void {}

  ramBytesUsed(): number {
    return 0;
  }

  getChildResources(): readonly Accountable[] {
    return [];
  }

  checkIntegrity(): void {}

  override getMergeInstance(): NormsProducer {
    return this;
  }

  override toString(): string {
    return "UndeadNormsProducer";
  }
}
