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

// Port of org.apache.lucene.index.FieldInvertState (Lucene 5.2.1).
// Deviation: the cached token attributes (offset / position increment / payload / term) belong to the analysis chain, which is
// not ported yet; only the attribute source reference is kept. Package-private fields are public + @internal.

import type { AttributeSource } from "../util/AttributeSource.js";

/**
 * This class tracks the number and position / offset parameters of terms being added to the index. The information
 * collected in this class is also used to calculate the normalization factor for a field.
 * @lucene.experimental
 */
export class FieldInvertState {
  /** @internal */ name: string;
  /** @internal */ position = 0;
  /** @internal */ length = 0;
  /** @internal */ numOverlap = 0;
  /** @internal */ offset = 0;
  /** @internal */ maxTermFrequency = 0;
  /** @internal */ uniqueTermCount = 0;
  /** @internal float */ boost = 0;
  /** @internal */ lastStartOffset = 0;
  /** @internal */ lastPosition = 0;
  /** @internal */ attributeSource: AttributeSource | null = null;

  /** Creates {code FieldInvertState} for the specified field name. */
  constructor(name: string);
  /** Creates {code FieldInvertState} for the specified field name and values for all fields. */
  constructor(name: string, position: number, length: number, numOverlap: number, offset: number, boost: number);
  constructor(name: string, position?: number, length?: number, numOverlap?: number, offset?: number, boost?: number) {
    this.name = name;
    if (position !== undefined) {
      this.position = position;
      this.length = length!;
      this.numOverlap = numOverlap!;
      this.offset = offset!;
      this.boost = Math.fround(boost!);
    }
  }

  /** Re-initialize the state */
  reset(): void {
    this.position = -1;
    this.length = 0;
    this.numOverlap = 0;
    this.offset = 0;
    this.maxTermFrequency = 0;
    this.uniqueTermCount = 0;
    this.boost = 1.0;
    this.lastStartOffset = 0;
    this.lastPosition = 0;
  }

  /** Get the last processed term position. */
  getPosition(): number {
    return this.position;
  }

  /** Get total number of terms in this field. */
  getLength(): number {
    return this.length;
  }

  /** Set length value. */
  setLength(length: number): void {
    this.length = length;
  }

  /** Get the number of terms with <code>positionIncrement == 0</code>. */
  getNumOverlap(): number {
    return this.numOverlap;
  }

  /** Set number of terms with <code>positionIncrement == 0</code>. */
  setNumOverlap(numOverlap: number): void {
    this.numOverlap = numOverlap;
  }

  /** Get end offset of the last processed term. */
  getOffset(): number {
    return this.offset;
  }

  /** Get boost value. This is the cumulative product of document boost and field boost for all field instances sharing the same field name. */
  getBoost(): number {
    return this.boost;
  }

  /** Set boost value. */
  setBoost(boost: number): void {
    this.boost = Math.fround(boost);
  }

  /** Get the maximum term-frequency encountered for any term in the field. */
  getMaxTermFrequency(): number {
    return this.maxTermFrequency;
  }

  /** Return the number of unique terms encountered in this field. */
  getUniqueTermCount(): number {
    return this.uniqueTermCount;
  }

  getAttributeSource(): AttributeSource | null {
    return this.attributeSource;
  }

  /** Return the field's name */
  getName(): string {
    return this.name;
  }
}
