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

// Port of org.apache.lucene.codecs.blocktree.SegmentTermsEnumFrame (Lucene 5.2.1).
// Deviations: file pointers are numbers (vLongs read as bigint are converted); the longs read from the floor data and
// the "code" values are handled as bigint where Java shifts/masks them.

import type { BlockTermState } from "../BlockTermState.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import { TermsEnumSeekStatus } from "../../index/TermsEnum.js";
import { ByteArrayDataInput } from "../../store/ByteArrayDataInput.js";
import { ArrayUtil } from "../../util/ArrayUtil.js";
import { lassert } from "../../util/assertions.js";
import type { BytesRef } from "../../util/BytesRef.js";
import type { FSTArc } from "../../util/fst/FST.js";
import type { SegmentTermsEnum } from "./SegmentTermsEnum.js";

export class SegmentTermsEnumFrame {
  // Our index in stack[]:
  readonly ord: number;

  hasTerms = false;
  hasTermsOrig = false;
  isFloor = false;

  arc: FSTArc<BytesRef> | null = null;

  readonly versionAutoPrefix: boolean;

  // File pointer where this block was loaded from
  fp = 0;
  fpOrig = 0;
  fpEnd = 0;

  suffixBytes: Uint8Array = new Uint8Array(128);
  readonly suffixesReader = new ByteArrayDataInput();

  statBytes: Uint8Array = new Uint8Array(64);
  readonly statsReader = new ByteArrayDataInput();

  floorData: Uint8Array = new Uint8Array(32);
  readonly floorDataReader = new ByteArrayDataInput();

  // Length of prefix shared by all terms in this block
  prefix = 0;

  // Number of entries (term or sub-block) in this block
  entCount = 0;

  // Which term we will next read, or -1 if the block isn't loaded yet
  nextEnt = 0;

  // True if this block is either not a floor block, or, it's the last sub-block of a floor block
  isLastInFloor = false;

  // True if all entries are terms
  isLeafBlock = false;

  lastSubFP = 0;

  nextFloorLabel = 0;
  numFollowFloorBlocks = 0;

  // Next term to decode metaData; we decode metaData lazily so that scanning to find the matching term is fast and
  // only if you find a match and app wants the stats or docs/positions enums, will we decode the metaData
  metaDataUpto = 0;

  readonly state: BlockTermState;

  // metadata buffer, holding monotonic values
  longs: number[];
  // metadata buffer, holding general values
  bytes: Uint8Array | null = null;
  bytesReader: ByteArrayDataInput | null = null;

  private readonly ste: SegmentTermsEnum;

  constructor(ste: SegmentTermsEnum, ord: number) {
    this.ste = ste;
    this.ord = ord;
    this.state = ste.fr.parent.postingsReader.newTermState();
    this.state.totalTermFreq = -1;
    this.longs = new Array<number>(ste.fr.longsSize).fill(0);
    this.versionAutoPrefix = ste.fr.parent.version >= BlockTreeTermsReaderVersions.VERSION_AUTO_PREFIX_TERMS;
  }

  setFloorData(input: ByteArrayDataInput, source: BytesRef): void {
    const numBytes = source.length - (input.getPosition() - source.offset);
    if (numBytes > this.floorData.length) {
      this.floorData = new Uint8Array(ArrayUtil.oversize(numBytes, 1));
    }
    this.floorData.set(source.bytes.subarray(source.offset + input.getPosition(), source.offset + input.getPosition() + numBytes), 0);
    this.floorDataReader.reset(this.floorData, 0, numBytes);
    this.numFollowFloorBlocks = this.floorDataReader.readVInt();
    this.nextFloorLabel = this.floorDataReader.readByte() & 0xff;
  }

  getTermBlockOrd(): number {
    return this.isLeafBlock ? this.nextEnt : this.state.termBlockOrd;
  }

  loadNextFloorBlock(): void {
    lassert(() => this.arc === null || this.isFloor, () => "arc=" + this.arc + " isFloor=" + this.isFloor);
    this.fp = this.fpEnd;
    this.nextEnt = -1;
    this.loadBlock();
  }

  /**
   * Does initial decode of next block of terms; this doesn't actually decode the docFreq, totalTermFreq, postings
   * details (frq/prx offset, etc.) metadata; it just loads them as byte[] blobs which are then decoded on-demand if
   * the metadata is ever requested for any term in this block. This enables terms-only intensive consumes (eg
   * certain MTQs, respelling) to not pay the price of decoding metadata they won't use.
   */
  loadBlock(): void {
    // Clone the IndexInput lazily, so that consumers that just pull a TermsEnum to seekExact(TermState) don't pay
    // this cost:
    this.ste.initIndexInput();

    if (this.nextEnt !== -1) {
      // Already loaded
      return;
    }
    const input = this.ste.in_!;

    input.seek(this.fp);
    let code = input.readVInt();
    this.entCount = code >>> 1;
    lassert(() => this.entCount > 0);
    this.isLastInFloor = (code & 1) !== 0;

    lassert(
      () => this.arc === null || this.isLastInFloor || this.isFloor,
      () => "fp=" + this.fp + " arc=" + this.arc + " isFloor=" + this.isFloor + " isLastInFloor=" + this.isLastInFloor,
    );

    // term suffixes:
    code = input.readVInt();
    this.isLeafBlock = (code & 1) !== 0;
    let numBytes = code >>> 1;
    if (this.suffixBytes.length < numBytes) {
      this.suffixBytes = new Uint8Array(ArrayUtil.oversize(numBytes, 1));
    }
    input.readBytes(this.suffixBytes, 0, numBytes);
    this.suffixesReader.reset(this.suffixBytes, 0, numBytes);

    // stats
    numBytes = input.readVInt();
    if (this.statBytes.length < numBytes) {
      this.statBytes = new Uint8Array(ArrayUtil.oversize(numBytes, 1));
    }
    input.readBytes(this.statBytes, 0, numBytes);
    this.statsReader.reset(this.statBytes, 0, numBytes);
    this.metaDataUpto = 0;

    this.state.termBlockOrd = 0;
    this.nextEnt = 0;
    this.lastSubFP = -1;

    // metadata
    numBytes = input.readVInt();
    if (this.bytes === null) {
      this.bytes = new Uint8Array(ArrayUtil.oversize(numBytes, 1));
      this.bytesReader = new ByteArrayDataInput();
    } else if (this.bytes.length < numBytes) {
      this.bytes = new Uint8Array(ArrayUtil.oversize(numBytes, 1));
    }
    input.readBytes(this.bytes, 0, numBytes);
    this.bytesReader!.reset(this.bytes, 0, numBytes);

    // Sub-blocks of a single floor block are always written one after another -- tail recurse:
    this.fpEnd = input.getFilePointer();
  }

  rewind(): void {
    // Force reload:
    this.fp = this.fpOrig;
    this.nextEnt = -1;
    this.hasTerms = this.hasTermsOrig;
    if (this.isFloor) {
      this.floorDataReader.rewind();
      this.numFollowFloorBlocks = this.floorDataReader.readVInt();
      lassert(() => this.numFollowFloorBlocks > 0);
      this.nextFloorLabel = this.floorDataReader.readByte() & 0xff;
    }
  }

  // Decodes next entry; returns true if it's a sub-block
  next(): boolean {
    if (this.isLeafBlock) {
      this.nextLeaf();
      return false;
    } else {
      return this.nextNonLeaf();
    }
  }

  nextLeaf(): void {
    lassert(
      () => this.nextEnt !== -1 && this.nextEnt < this.entCount,
      () => "nextEnt=" + this.nextEnt + " entCount=" + this.entCount + " fp=" + this.fp,
    );
    this.nextEnt++;
    this.suffix = this.suffixesReader.readVInt();
    this.startBytePos = this.suffixesReader.getPosition();
    this.ste.termB.setLength(this.prefix + this.suffix);
    this.ste.termB.grow(this.ste.termB.length());
    this.suffixesReader.readBytes(this.ste.termB.bytes(), this.prefix, this.suffix);
    this.ste.termExists = true;
  }

  nextNonLeaf(): boolean {
    for (;;) {
      if (this.nextEnt === this.entCount) {
        lassert(
          () => this.arc === null || (this.isFloor && this.isLastInFloor === false),
          () => "isFloor=" + this.isFloor + " isLastInFloor=" + this.isLastInFloor,
        );
        this.loadNextFloorBlock();
        if (this.isLeafBlock) {
          this.nextLeaf();
          return false;
        } else {
          continue;
        }
      }

      lassert(
        () => this.nextEnt !== -1 && this.nextEnt < this.entCount,
        () => "nextEnt=" + this.nextEnt + " entCount=" + this.entCount + " fp=" + this.fp,
      );
      this.nextEnt++;
      const code = this.suffixesReader.readVInt();
      if (this.versionAutoPrefix === false) {
        this.suffix = code >>> 1;
      } else {
        this.suffix = code >>> 2;
      }
      this.startBytePos = this.suffixesReader.getPosition();
      this.ste.termB.setLength(this.prefix + this.suffix);
      this.ste.termB.grow(this.ste.termB.length());
      this.suffixesReader.readBytes(this.ste.termB.bytes(), this.prefix, this.suffix);
      if (this.versionAutoPrefix === false) {
        if ((code & 1) === 0) {
          // A normal term
          this.ste.termExists = true;
          this.subCode = 0;
          this.state.termBlockOrd++;
          return false;
        } else {
          // A sub-block; make sub-FP absolute:
          this.ste.termExists = false;
          this.subCode = Number(this.suffixesReader.readVLong());
          this.lastSubFP = this.fp - this.subCode;
          return true;
        }
      } else {
        switch (code & 3) {
          case 0:
            // A normal term
            this.ste.termExists = true;
            this.subCode = 0;
            this.state.termBlockOrd++;
            return false;
          case 1:
            // A sub-block; make sub-FP absolute:
            this.ste.termExists = false;
            this.subCode = Number(this.suffixesReader.readVLong());
            this.lastSubFP = this.fp - this.subCode;
            return true;
          case 2:
          case 3:
            // A prefix term: skip it
            this.state.termBlockOrd++;
            this.suffixesReader.readByte();
            continue;
        }
      }
    }
  }

  scanToFloorFrame(target: BytesRef): void {
    if (!this.isFloor || target.length <= this.prefix) {
      return;
    }

    const targetLabel = target.bytes[target.offset + this.prefix]! & 0xff;

    if (targetLabel < this.nextFloorLabel) {
      // already on correct block
      return;
    }

    lassert(() => this.numFollowFloorBlocks !== 0);

    let newFP = this.fpOrig;
    for (;;) {
      const code = this.floorDataReader.readVLong();
      newFP = this.fpOrig + Number(code >> 1n);
      this.hasTerms = (code & 1n) !== 0n;

      this.isLastInFloor = this.numFollowFloorBlocks === 1;
      this.numFollowFloorBlocks--;

      if (this.isLastInFloor) {
        this.nextFloorLabel = 256;
        break;
      } else {
        this.nextFloorLabel = this.floorDataReader.readByte() & 0xff;
        if (targetLabel < this.nextFloorLabel) {
          break;
        }
      }
    }

    if (newFP !== this.fp) {
      // Force re-load of the block:
      this.nextEnt = -1;
      this.fp = newFP;
    }
  }

  decodeMetaData(): void {
    // lazily catch up on metadata decode:
    const limit = this.getTermBlockOrd();
    let absolute = this.metaDataUpto === 0;
    lassert(() => limit > 0);

    const fr = this.ste.fr;
    while (this.metaDataUpto < limit) {
      // stats
      this.state.docFreq = this.statsReader.readVInt();
      if (fr.fieldInfo.getIndexOptions() !== IndexOptions.DOCS) {
        this.state.totalTermFreq = this.state.docFreq + Number(this.statsReader.readVLong());
      }
      // metadata
      for (let i = 0; i < fr.longsSize; i++) {
        this.longs[i] = Number(this.bytesReader!.readVLong());
      }
      fr.parent.postingsReader.decodeTerm(this.longs, this.bytesReader!, fr.fieldInfo, this.state, absolute);

      this.metaDataUpto++;
      absolute = false;
    }
    this.state.termBlockOrd = this.metaDataUpto;
  }

  // Used only by assert
  private prefixMatches(target: BytesRef): boolean {
    for (let bytePos = 0; bytePos < this.prefix; bytePos++) {
      if (target.bytes[target.offset + bytePos] !== this.ste.termB.byteAt(bytePos)) {
        return false;
      }
    }
    return true;
  }

  // Scans to sub-block that has this target fp; only called by next(); NOTE: does not set startBytePos/suffix as a
  // side effect
  scanToSubBlock(subFP: number): void {
    lassert(() => !this.isLeafBlock);
    if (this.lastSubFP === subFP) {
      // already positioned
      return;
    }
    lassert(() => subFP < this.fp, () => "fp=" + this.fp + " subFP=" + subFP);
    const targetSubCode = this.fp - subFP;
    for (;;) {
      lassert(() => this.nextEnt < this.entCount);
      this.nextEnt++;
      const code = this.suffixesReader.readVInt();
      if (this.versionAutoPrefix === false) {
        this.suffixesReader.skipBytes(code >>> 1);
        if ((code & 1) !== 0) {
          const subCode = Number(this.suffixesReader.readVLong());
          if (targetSubCode === subCode) {
            this.lastSubFP = subFP;
            return;
          }
        } else {
          this.state.termBlockOrd++;
        }
      } else {
        const flag = code & 3;
        this.suffixesReader.skipBytes(code >>> 2);
        if (flag === 1) {
          // Sub-block
          const subCode = Number(this.suffixesReader.readVLong());
          if (targetSubCode === subCode) {
            this.lastSubFP = subFP;
            return;
          }
        } else {
          this.state.termBlockOrd++;
          if (flag === 2 || flag === 3) {
            // Floor'd prefix term
            this.suffixesReader.readByte();
          }
        }
      }
    }
  }

  // NOTE: sets startBytePos/suffix as a side effect
  scanToTerm(target: BytesRef, exactOnly: boolean): TermsEnumSeekStatus {
    return this.isLeafBlock ? this.scanToTermLeaf(target, exactOnly) : this.scanToTermNonLeaf(target, exactOnly);
  }

  private startBytePos = 0;
  private suffix = 0;
  private subCode = 0;

  // Target's prefix matches this block's prefix; we scan the entries check if the suffix matches.
  scanToTermLeaf(target: BytesRef, exactOnly: boolean): TermsEnumSeekStatus {
    lassert(() => this.nextEnt !== -1);

    this.ste.termExists = true;
    this.subCode = 0;

    if (this.nextEnt === this.entCount) {
      if (exactOnly) {
        this.fillTerm();
      }
      return TermsEnumSeekStatus.END;
    }

    lassert(() => this.prefixMatches(target));

    // Loop over each entry (term or sub-block) in this block:
    nextTerm: for (;;) {
      this.nextEnt++;

      this.suffix = this.suffixesReader.readVInt();

      const termLen = this.prefix + this.suffix;
      this.startBytePos = this.suffixesReader.getPosition();
      this.suffixesReader.skipBytes(this.suffix);

      const targetLimit = target.offset + (target.length < termLen ? target.length : termLen);
      let targetPos = target.offset + this.prefix;

      // Loop over bytes in the suffix, comparing to the target
      let bytePos = this.startBytePos;
      for (;;) {
        let cmp: number;
        let stop: boolean;
        if (targetPos < targetLimit) {
          cmp = (this.suffixBytes[bytePos++]! & 0xff) - (target.bytes[targetPos++]! & 0xff);
          stop = false;
        } else {
          lassert(() => targetPos === targetLimit);
          cmp = termLen - target.length;
          stop = true;
        }

        if (cmp < 0) {
          // Current entry is still before the target; keep scanning
          if (this.nextEnt === this.entCount) {
            // We are done scanning this block
            break nextTerm;
          } else {
            continue nextTerm;
          }
        } else if (cmp > 0) {
          // Done! Current entry is after target -- return NOT_FOUND:
          this.fillTerm();
          return TermsEnumSeekStatus.NOT_FOUND;
        } else if (stop) {
          // Exact match!

          // This cannot be a sub-block because we would have followed the index to this sub-block from the start:
          lassert(() => this.ste.termExists);
          this.fillTerm();
          return TermsEnumSeekStatus.FOUND;
        }
      }
    }

    // It is possible (and OK) that terms index pointed us at this block, but, we scanned the entire block and did
    // not find the term to position to. This happens when the target is after the last term in the block (but,
    // before the next term in the index). EG target could be foozzz, and terms index pointed us to the foo* block,
    // but the last term in this block was fooz (and, eg, first term in the next block will bee fop).
    if (exactOnly) {
      this.fillTerm();
    }

    // TODO: not consistent that in the not-exact case we don't next() into the next frame here
    return TermsEnumSeekStatus.END;
  }

  // Target's prefix matches this block's prefix; we scan the entries check if the suffix matches.
  scanToTermNonLeaf(target: BytesRef, exactOnly: boolean): TermsEnumSeekStatus {
    lassert(() => this.nextEnt !== -1);

    if (this.nextEnt === this.entCount) {
      if (exactOnly) {
        this.fillTerm();
        this.ste.termExists = this.subCode === 0;
      }
      return TermsEnumSeekStatus.END;
    }

    lassert(() => this.prefixMatches(target));

    // Loop over each entry (term or sub-block) in this block:
    nextTerm: while (this.nextEnt < this.entCount) {
      this.nextEnt++;

      const code = this.suffixesReader.readVInt();
      if (this.versionAutoPrefix === false) {
        this.suffix = code >>> 1;
      } else {
        this.suffix = code >>> 2;
      }

      const termLen = this.prefix + this.suffix;
      this.startBytePos = this.suffixesReader.getPosition();
      this.suffixesReader.skipBytes(this.suffix);
      if (this.versionAutoPrefix === false) {
        this.ste.termExists = (code & 1) === 0;
        if (this.ste.termExists) {
          this.state.termBlockOrd++;
          this.subCode = 0;
        } else {
          this.subCode = Number(this.suffixesReader.readVLong());
          this.lastSubFP = this.fp - this.subCode;
        }
      } else {
        switch (code & 3) {
          case 0:
            // Normal term
            this.ste.termExists = true;
            this.state.termBlockOrd++;
            this.subCode = 0;
            break;
          case 1:
            // Sub-block
            this.ste.termExists = false;
            this.subCode = Number(this.suffixesReader.readVLong());
            this.lastSubFP = this.fp - this.subCode;
            break;
          case 2:
          case 3:
            // Floor prefix term: skip it
            this.suffixesReader.readByte();
            this.ste.termExists = false;
            this.state.termBlockOrd++;
            continue nextTerm;
        }
      }

      const targetLimit = target.offset + (target.length < termLen ? target.length : termLen);
      let targetPos = target.offset + this.prefix;

      // Loop over bytes in the suffix, comparing to the target
      let bytePos = this.startBytePos;
      for (;;) {
        let cmp: number;
        let stop: boolean;
        if (targetPos < targetLimit) {
          cmp = (this.suffixBytes[bytePos++]! & 0xff) - (target.bytes[targetPos++]! & 0xff);
          stop = false;
        } else {
          lassert(() => targetPos === targetLimit);
          cmp = termLen - target.length;
          stop = true;
        }

        if (cmp < 0) {
          // Current entry is still before the target; keep scanning
          continue nextTerm;
        } else if (cmp > 0) {
          // Done! Current entry is after target -- return NOT_FOUND:
          this.fillTerm();

          if (!exactOnly && !this.ste.termExists) {
            // We are on a sub-block, and caller wants us to position to the next term after the target, so we must
            // recurse into the sub-frame(s):
            this.ste.currentFrame = this.ste.pushFrameFP(null, this.ste.currentFrame.lastSubFP, termLen);
            this.ste.currentFrame.loadBlock();
            while (this.ste.currentFrame.next()) {
              this.ste.currentFrame = this.ste.pushFrameFP(null, this.ste.currentFrame.lastSubFP, this.ste.termB.length());
              this.ste.currentFrame.loadBlock();
            }
          }

          return TermsEnumSeekStatus.NOT_FOUND;
        } else if (stop) {
          // Exact match!

          // This cannot be a sub-block because we would have followed the index to this sub-block from the start:
          lassert(() => this.ste.termExists);
          this.fillTerm();
          return TermsEnumSeekStatus.FOUND;
        }
      }
    }

    // It is possible (and OK) that terms index pointed us at this block, but, we scanned the entire block and did
    // not find the term to position to (see scanToTermLeaf).
    if (exactOnly) {
      this.fillTerm();
    }

    // TODO: not consistent that in the not-exact case we don't next() into the next frame here
    return TermsEnumSeekStatus.END;
  }

  private fillTerm(): void {
    const termLength = this.prefix + this.suffix;
    this.ste.termB.setLength(termLength);
    this.ste.termB.grow(termLength);
    this.ste.termB.bytes().set(this.suffixBytes.subarray(this.startBytePos, this.startBytePos + this.suffix), this.prefix);
  }
}

/** Version constants of BlockTreeTermsReader (kept here to avoid an import cycle at module evaluation time). */
export const BlockTreeTermsReaderVersions = {
  VERSION_START: 0,
  VERSION_AUTO_PREFIX_TERMS: 1,
  VERSION_CURRENT: 1,
} as const;
