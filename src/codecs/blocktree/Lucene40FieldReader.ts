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

// Port of org.apache.lucene.codecs.blocktree.Lucene40FieldReader (Lucene 5.2.1 backward-codecs).
// Deviations: numbers instead of longs; intersect() needs util.automaton (CompiledAutomaton / IntersectTermsEnum),
// which is not ported yet, so it throws UnsupportedOperationException; BASE_RAM_BYTES_USED is the value measured on
// the JVM (shallowSizeOfInstance(Lucene40FieldReader) = 88, 3 x BytesRef = 3 x 24).

import { UnsupportedOperationException } from "../../errors.js";
import type { FieldInfo } from "../../index/FieldInfo.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import { Terms } from "../../index/Terms.js";
import type { TermsEnum } from "../../index/TermsEnum.js";
import { ByteArrayDataInput } from "../../store/ByteArrayDataInput.js";
import type { IndexInput } from "../../store/IndexInput.js";
import type { Accountable } from "../../util/Accountable.js";
import { Accountables } from "../../util/Accountables.js";
import { lassert } from "../../util/assertions.js";
import type { BytesRef } from "../../util/BytesRef.js";
import { ByteSequenceOutputs } from "../../util/fst/ByteSequenceOutputs.js";
import { FST } from "../../util/fst/FST.js";
import { Lucene40BlockTreeTermsReader } from "./Lucene40BlockTreeTermsReader.js";
import { Lucene40SegmentTermsEnum } from "./Lucene40SegmentTermsEnum.js";
import type { Lucene40Stats } from "./Lucene40Stats.js";

/**
 * BlockTree's implementation of {@link Terms}.
 * @deprecated Only for 4.x backcompat
 */
export class Lucene40FieldReader extends Terms implements Accountable {
  private static readonly BASE_RAM_BYTES_USED = 88 + 3 * 24;

  readonly numTerms: number;
  readonly fieldInfo: FieldInfo;
  readonly sumTotalTermFreq: number;
  readonly sumDocFreq: number;
  readonly docCount: number;
  readonly indexStartFP: number;
  readonly rootBlockFP: number;
  readonly rootCode: BytesRef;
  readonly minTerm: BytesRef | null;
  readonly maxTerm: BytesRef | null;
  readonly longsSize: number;
  readonly parent: Lucene40BlockTreeTermsReader;

  readonly index: FST<BytesRef> | null;

  /** @internal */
  constructor(
    parent: Lucene40BlockTreeTermsReader,
    fieldInfo: FieldInfo,
    numTerms: number,
    rootCode: BytesRef,
    sumTotalTermFreq: number,
    sumDocFreq: number,
    docCount: number,
    indexStartFP: number,
    longsSize: number,
    indexIn: IndexInput | null,
    minTerm: BytesRef | null,
    maxTerm: BytesRef | null,
  ) {
    super();
    lassert(() => numTerms > 0);
    this.fieldInfo = fieldInfo;
    this.parent = parent;
    this.numTerms = numTerms;
    this.sumTotalTermFreq = sumTotalTermFreq;
    this.sumDocFreq = sumDocFreq;
    this.docCount = docCount;
    this.indexStartFP = indexStartFP;
    this.rootCode = rootCode;
    this.longsSize = longsSize;
    this.minTerm = minTerm;
    this.maxTerm = maxTerm;
    // if (DEBUG) {
    //   System.out.println("BTTR: seg=" + segment + " field=" + fieldInfo.name + " rootBlockCode=" + rootCode + " divisor=" + indexDivisor);
    // }

    this.rootBlockFP = Number(new ByteArrayDataInput(rootCode.bytes, rootCode.offset, rootCode.length).readVLong() >> BigInt(Lucene40BlockTreeTermsReader.OUTPUT_FLAGS_NUM_BITS));

    if (indexIn !== null) {
      const clone = indexIn.clone();
      clone.seek(indexStartFP);
      this.index = new FST<BytesRef>(clone, ByteSequenceOutputs.getSingleton());
    } else {
      this.index = null;
    }
  }

  override getMin(): BytesRef | null {
    if (this.minTerm === null) {
      return super.getMin();
    } else {
      return this.minTerm;
    }
  }

  override getMax(): BytesRef | null {
    if (this.maxTerm === null) {
      return super.getMax();
    } else {
      return this.maxTerm;
    }
  }

  /** For debugging -- used by CheckIndex too */
  override getStats(): Lucene40Stats {
    return new Lucene40SegmentTermsEnum(this).computeBlockStats();
  }

  hasFreqs(): boolean {
    return this.fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS;
  }

  hasOffsets(): boolean {
    return this.fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS;
  }

  hasPositions(): boolean {
    return this.fieldInfo.getIndexOptions() >= IndexOptions.DOCS_AND_FREQS_AND_POSITIONS;
  }

  hasPayloads(): boolean {
    return this.fieldInfo.hasPayloads();
  }

  iterator(): TermsEnum {
    return new Lucene40SegmentTermsEnum(this);
  }

  size(): number {
    return this.numTerms;
  }

  getSumTotalTermFreq(): number {
    return this.sumTotalTermFreq;
  }

  getSumDocFreq(): number {
    return this.sumDocFreq;
  }

  getDocCount(): number {
    return this.docCount;
  }

  override intersect(_compiled: unknown, _startTerm: BytesRef | null): TermsEnum {
    throw new UnsupportedOperationException("BlockTree IntersectTermsEnum needs util.automaton (not ported yet)");
  }

  ramBytesUsed(): number {
    return Lucene40FieldReader.BASE_RAM_BYTES_USED + (this.index !== null ? this.index.ramBytesUsed() : 0);
  }

  getChildResources(): readonly Accountable[] {
    if (this.index === null) {
      return [];
    } else {
      return [Accountables.namedAccountable("term index", this.index)];
    }
  }

  override toString(): string {
    return "BlockTreeTerms(terms=" + this.numTerms + ",postings=" + this.sumDocFreq + ",positions=" + this.sumTotalTermFreq + ",docs=" + this.docCount + ")";
  }
}
