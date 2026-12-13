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

// Port of org.apache.lucene.codecs.blocktree.Lucene40Stats (Lucene 5.2.1).
// Deviation: long counters are numbers; blockCountByPrefixLen is an Int32Array.

import { IllegalStateException } from "../../errors.js";
import { ArrayUtil } from "../../util/ArrayUtil.js";
import { lassert } from "../../util/assertions.js";
import type { BytesRef } from "../../util/BytesRef.js";
import type { Lucene40SegmentTermsEnumFrame } from "./Lucene40SegmentTermsEnumFrame.js";

/**
 * BlockTree statistics for a single field returned by {@link Lucene40FieldReader.getStats}.
 * @lucene.internal
 */
export class Lucene40Stats {
  /** How many nodes in the index FST. */
  indexNodeCount = 0;
  /** How many arcs in the index FST. */
  indexArcCount = 0;
  /** Byte size of the index. */
  indexNumBytes = 0;
  /** Total number of terms in the field. */
  totalTermCount = 0;
  /** Total number of bytes (sum of term lengths) across all terms in the field. */
  totalTermBytes = 0;
  /** The number of normal (non-floor) blocks in the terms file. */
  nonFloorBlockCount = 0;
  /** The number of floor blocks (meta-blocks larger than the allowed maxItemsPerBlock) in the terms file. */
  floorBlockCount = 0;
  /** The number of sub-blocks within the floor blocks. */
  floorSubBlockCount = 0;
  /** The number of "internal" blocks (that have both terms and sub-blocks). */
  mixedBlockCount = 0;
  /** The number of "leaf" blocks (blocks that have only terms). */
  termsOnlyBlockCount = 0;
  /** The number of "internal" blocks that do not contain terms (have only sub-blocks). */
  subBlocksOnlyBlockCount = 0;
  /** Total number of blocks. */
  totalBlockCount = 0;
  /** Number of blocks at each prefix depth. */
  blockCountByPrefixLen: Int32Array = new Int32Array(10);
  private startBlockCount = 0;
  private endBlockCount = 0;
  /** Total number of bytes used to store term suffixes. */
  totalBlockSuffixBytes = 0;
  /** Total number of bytes used to store term stats (not including what the {@link PostingsReaderBase} stores. */
  totalBlockStatsBytes = 0;
  /** Total bytes stored by the {@link PostingsReaderBase}, plus the other few vInts stored in the frame. */
  totalBlockOtherBytes = 0;
  /** Segment name. */
  readonly segment: string;
  /** Field name. */
  readonly field: string;

  /** @internal */
  constructor(segment: string, field: string) {
    this.segment = segment;
    this.field = field;
  }

  /** @internal */
  startBlock(frame: Lucene40SegmentTermsEnumFrame, isFloor: boolean): void {
    this.totalBlockCount++;
    if (isFloor) {
      if (frame.fp === frame.fpOrig) {
        this.floorBlockCount++;
      }
      this.floorSubBlockCount++;
    } else {
      this.nonFloorBlockCount++;
    }

    if (this.blockCountByPrefixLen.length <= frame.prefix) {
      this.blockCountByPrefixLen = ArrayUtil.grow(this.blockCountByPrefixLen, 1 + frame.prefix);
    }
    this.blockCountByPrefixLen[frame.prefix]!++;
    this.startBlockCount++;
    this.totalBlockSuffixBytes += frame.suffixesReader.length();
    this.totalBlockStatsBytes += frame.statsReader.length();
  }

  /** @internal */
  endBlock(frame: Lucene40SegmentTermsEnumFrame): void {
    const termCount = frame.isLeafBlock ? frame.entCount : frame.state.termBlockOrd;
    const subBlockCount = frame.entCount - termCount;
    this.totalTermCount += termCount;
    if (termCount !== 0 && subBlockCount !== 0) {
      this.mixedBlockCount++;
    } else if (termCount !== 0) {
      this.termsOnlyBlockCount++;
    } else if (subBlockCount !== 0) {
      this.subBlocksOnlyBlockCount++;
    } else {
      throw new IllegalStateException();
    }
    this.endBlockCount++;
    const otherBytes = frame.fpEnd - frame.fp - frame.suffixesReader.length() - frame.statsReader.length();
    lassert(() => otherBytes > 0, () => "otherBytes=" + otherBytes + " frame.fp=" + frame.fp + " frame.fpEnd=" + frame.fpEnd);
    this.totalBlockOtherBytes += otherBytes;
  }

  /** @internal */
  term(term: BytesRef): void {
    this.totalTermBytes += term.length;
  }

  /** @internal */
  finish(): void {
    lassert(() => this.startBlockCount === this.endBlockCount, () => "startBlockCount=" + this.startBlockCount + " endBlockCount=" + this.endBlockCount);
    lassert(
      () => this.totalBlockCount === this.floorSubBlockCount + this.nonFloorBlockCount,
      () => "floorSubBlockCount=" + this.floorSubBlockCount + " nonFloorBlockCount=" + this.nonFloorBlockCount + " totalBlockCount=" + this.totalBlockCount,
    );
    lassert(
      () => this.totalBlockCount === this.mixedBlockCount + this.termsOnlyBlockCount + this.subBlocksOnlyBlockCount,
      () =>
        "totalBlockCount=" + this.totalBlockCount + " mixedBlockCount=" + this.mixedBlockCount + " subBlocksOnlyBlockCount=" +
        this.subBlocksOnlyBlockCount + " termsOnlyBlockCount=" + this.termsOnlyBlockCount,
    );
  }

  toString(): string {
    let out = "";
    const println = (s: string): void => {
      out += s + "\n";
    };
    const f1 = (x: number): string => x.toFixed(1); // String.format(Locale.ROOT, "%.1f", x)
    println("  index FST:");
    println("    " + this.indexNodeCount + " nodes");
    println("    " + this.indexArcCount + " arcs");
    println("    " + this.indexNumBytes + " bytes");
    println("  terms:");
    println("    " + this.totalTermCount + " terms");
    println("    " + this.totalTermBytes + " bytes" + (this.totalTermCount !== 0 ? " (" + f1(this.totalTermBytes / this.totalTermCount) + " bytes/term)" : ""));
    println("  blocks:");
    println("    " + this.totalBlockCount + " blocks");
    println("    " + this.termsOnlyBlockCount + " terms-only blocks");
    println("    " + this.subBlocksOnlyBlockCount + " sub-block-only blocks");
    println("    " + this.mixedBlockCount + " mixed blocks");
    println("    " + this.floorBlockCount + " floor blocks");
    println("    " + (this.totalBlockCount - this.floorSubBlockCount) + " non-floor blocks");
    println("    " + this.floorSubBlockCount + " floor sub-blocks");
    println("    " + this.totalBlockSuffixBytes + " term suffix bytes" + (this.totalBlockCount !== 0 ? " (" + f1(this.totalBlockSuffixBytes / this.totalBlockCount) + " suffix-bytes/block)" : ""));
    println("    " + this.totalBlockStatsBytes + " term stats bytes" + (this.totalBlockCount !== 0 ? " (" + f1(this.totalBlockStatsBytes / this.totalBlockCount) + " stats-bytes/block)" : ""));
    println("    " + this.totalBlockOtherBytes + " other bytes" + (this.totalBlockCount !== 0 ? " (" + f1(this.totalBlockOtherBytes / this.totalBlockCount) + " other-bytes/block)" : ""));
    if (this.totalBlockCount !== 0) {
      println("    by prefix length:");
      let total = 0;
      for (let prefix = 0; prefix < this.blockCountByPrefixLen.length; prefix++) {
        const blockCount = this.blockCountByPrefixLen[prefix]!;
        total += blockCount;
        if (blockCount !== 0) {
          println("      " + String(prefix).padStart(2, " ") + ": " + blockCount);
        }
      }
      lassert(() => this.totalBlockCount === total);
    }
    return out;
  }
}
