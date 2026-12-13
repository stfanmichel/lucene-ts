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

// Port of org.apache.lucene.codecs.blocktree.Lucene40SegmentTermsEnum (Lucene 5.2.1 backward-codecs).
// Deviations: Java overloads seekExact(BytesRef) / seekExact(long) / seekExact(BytesRef, TermState) map onto the
// protected seekExactTerm / seekExactOrd / seekExactState hooks of TermsEnum; pushFrame(arc, long fp, int length) is
// named pushFrameFP; the debugging printSeekState/brToString are not ported; `in` is `in_`.

import { IllegalStateException, UnsupportedOperationException } from "../../errors.js";
import { IndexOptions } from "../../index/IndexOptions.js";
import { PostingsEnum } from "../../index/PostingsEnum.js";
import type { TermState } from "../../index/TermState.js";
import { TermsEnum, TermsEnumSeekStatus } from "../../index/TermsEnum.js";
import { ByteArrayDataInput } from "../../store/ByteArrayDataInput.js";
import type { IndexInput } from "../../store/IndexInput.js";
import { ArrayUtil } from "../../util/ArrayUtil.js";
import { lassert } from "../../util/assertions.js";
import type { Bits } from "../../util/Bits.js";
import { BytesRef } from "../../util/BytesRef.js";
import { BytesRefBuilder } from "../../util/BytesRefBuilder.js";
import { FST, FSTArc } from "../../util/fst/FST.js";
import type { FSTBytesReader } from "../../util/fst/FSTBytesReader.js";
import { BlockTermState } from "../BlockTermState.js";
import { Lucene40BlockTreeTermsReader } from "./Lucene40BlockTreeTermsReader.js";
import type { Lucene40FieldReader } from "./Lucene40FieldReader.js";
import { Lucene40SegmentTermsEnumFrame } from "./Lucene40SegmentTermsEnumFrame.js";
import { Lucene40Stats } from "./Lucene40Stats.js";

const OLD_NULL_SEMANTICS = 1 << 14; // DocsAndPositionsEnum.OLD_NULL_SEMANTICS (deprecated)

/**
 * Iterates through terms in this field
 * @deprecated Only for 4.x backcompat
 */
export class Lucene40SegmentTermsEnum extends TermsEnum {
  // Lazy init:
  in_: IndexInput | null = null;

  private stack: Lucene40SegmentTermsEnumFrame[] = [];
  private readonly staticFrame: Lucene40SegmentTermsEnumFrame;
  currentFrame: Lucene40SegmentTermsEnumFrame;
  termExists = false;
  readonly fr: Lucene40FieldReader;

  private targetBeforeCurrentLength = 0;

  private readonly scratchReader = new ByteArrayDataInput();

  // What prefix of the current term was present in the index; when we only next() through the index, this stays at
  // 0. It's only set when we seekCeil/Exact:
  private validIndexPrefix = 0;

  // assert only:
  private eof = false;

  /** Java field `term` (a BytesRefBuilder); renamed because TermsEnum.term() is a method. */
  readonly termB = new BytesRefBuilder();
  private readonly fstReader: FSTBytesReader | null;

  private arcs: FSTArc<BytesRef>[] = [new FST.Arc<BytesRef>()];

  constructor(fr: Lucene40FieldReader) {
    super();
    this.fr = fr;

    this.stack = [];

    // Used to hold seek by TermState, or cached seek
    this.staticFrame = new Lucene40SegmentTermsEnumFrame(this, -1);

    if (fr.index === null) {
      this.fstReader = null;
    } else {
      this.fstReader = fr.index.getBytesReader();
    }

    // Init w/ root block; don't use index since it may not (and need not) have been loaded
    for (let arcIdx = 0; arcIdx < this.arcs.length; arcIdx++) {
      this.arcs[arcIdx] = new FST.Arc<BytesRef>();
    }

    this.currentFrame = this.staticFrame;
    if (fr.index !== null) {
      const arc = fr.index.getFirstArc(this.arcs[0]!);
      // Empty string prefix must have an output in the index!
      lassert(() => arc.isFinal());
    }
    this.validIndexPrefix = 0;
  }

  initIndexInput(): void {
    if (this.in_ === null) {
      this.in_ = this.fr.parent.termsIn.clone();
    }
  }

  /** Runs next() through the entire terms dict, computing aggregate statistics. */
  computeBlockStats(): Lucene40Stats {
    const stats = new Lucene40Stats(this.fr.parent.segment, this.fr.fieldInfo.name);
    if (this.fr.index !== null) {
      stats.indexNodeCount = this.fr.index.getNodeCount();
      stats.indexArcCount = this.fr.index.getArcCount();
      stats.indexNumBytes = this.fr.index.ramBytesUsed();
    }

    this.currentFrame = this.staticFrame;
    let arc: FSTArc<BytesRef> | null;
    if (this.fr.index !== null) {
      arc = this.fr.index.getFirstArc(this.arcs[0]!);
      // Empty string prefix must have an output in the index!
      lassert(() => arc!.isFinal());
    } else {
      arc = null;
    }

    // Empty string prefix must have an output in the index!
    this.currentFrame = this.pushFrame(arc, this.fr.rootCode, 0);
    this.currentFrame.fpOrig = this.currentFrame.fp;
    this.currentFrame.loadBlock();
    this.validIndexPrefix = 0;

    stats.startBlock(this.currentFrame, !this.currentFrame.isLastInFloor);

    allTerms: for (;;) {
      // Pop finished blocks
      while (this.currentFrame.nextEnt === this.currentFrame.entCount) {
        stats.endBlock(this.currentFrame);
        if (!this.currentFrame.isLastInFloor) {
          this.currentFrame.loadNextFloorBlock();
          stats.startBlock(this.currentFrame, true);
        } else {
          if (this.currentFrame.ord === 0) {
            break allTerms;
          }
          const lastFP = this.currentFrame.fpOrig;
          this.currentFrame = this.stack[this.currentFrame.ord - 1]!;
          lassert(() => lastFP === this.currentFrame.lastSubFP);
        }
      }

      for (;;) {
        if (this.currentFrame.next()) {
          // Push to new block:
          this.currentFrame = this.pushFrameFP(null, this.currentFrame.lastSubFP, this.termB.length());
          this.currentFrame.fpOrig = this.currentFrame.fp;
          // This is a "next" frame -- even if it's floor'd we must pretend it isn't so we don't try to scan to the
          // right floor frame:
          this.currentFrame.isFloor = false;
          this.currentFrame.loadBlock();
          stats.startBlock(this.currentFrame, !this.currentFrame.isLastInFloor);
        } else {
          stats.term(this.termB.get());
          break;
        }
      }
    }

    stats.finish();

    // Put root frame back:
    this.currentFrame = this.staticFrame;
    if (this.fr.index !== null) {
      arc = this.fr.index.getFirstArc(this.arcs[0]!);
      // Empty string prefix must have an output in the index!
      lassert(() => arc!.isFinal());
    } else {
      arc = null;
    }
    this.currentFrame = this.pushFrame(arc, this.fr.rootCode, 0);
    this.currentFrame.rewind();
    this.currentFrame.loadBlock();
    this.validIndexPrefix = 0;
    this.termB.clear();

    return stats;
  }

  private getFrame(ord: number): Lucene40SegmentTermsEnumFrame {
    if (ord >= this.stack.length) {
      const next: Lucene40SegmentTermsEnumFrame[] = new Array<Lucene40SegmentTermsEnumFrame>(ArrayUtil.oversize(1 + ord, 4));
      for (let i = 0; i < this.stack.length; i++) next[i] = this.stack[i]!;
      for (let stackOrd = this.stack.length; stackOrd < next.length; stackOrd++) {
        next[stackOrd] = new Lucene40SegmentTermsEnumFrame(this, stackOrd);
      }
      this.stack = next;
    }
    lassert(() => this.stack[ord]!.ord === ord);
    return this.stack[ord]!;
  }

  private getArc(ord: number): FSTArc<BytesRef> {
    if (ord >= this.arcs.length) {
      const next: FSTArc<BytesRef>[] = new Array<FSTArc<BytesRef>>(ArrayUtil.oversize(1 + ord, 4));
      for (let i = 0; i < this.arcs.length; i++) next[i] = this.arcs[i]!;
      for (let arcOrd = this.arcs.length; arcOrd < next.length; arcOrd++) {
        next[arcOrd] = new FST.Arc<BytesRef>();
      }
      this.arcs = next;
    }
    return this.arcs[ord]!;
  }

  // Pushes a frame we seek'd to
  pushFrame(arc: FSTArc<BytesRef> | null, frameData: BytesRef, length: number): Lucene40SegmentTermsEnumFrame {
    this.scratchReader.reset(frameData.bytes, frameData.offset, frameData.length);
    const code = this.scratchReader.readVLong();
    const fpSeek = Number(code >> BigInt(Lucene40BlockTreeTermsReader.OUTPUT_FLAGS_NUM_BITS));
    const f = this.getFrame(1 + this.currentFrame.ord);
    f.hasTerms = (code & BigInt(Lucene40BlockTreeTermsReader.OUTPUT_FLAG_HAS_TERMS)) !== 0n;
    f.hasTermsOrig = f.hasTerms;
    f.isFloor = (code & BigInt(Lucene40BlockTreeTermsReader.OUTPUT_FLAG_IS_FLOOR)) !== 0n;
    if (f.isFloor) {
      f.setFloorData(this.scratchReader, frameData);
    }
    this.pushFrameFP(arc, fpSeek, length);

    return f;
  }

  // Pushes next'd frame or seek'd frame; we later lazy-load the frame only when needed
  pushFrameFP(arc: FSTArc<BytesRef> | null, fp: number, length: number): Lucene40SegmentTermsEnumFrame {
    const f = this.getFrame(1 + this.currentFrame.ord);
    f.arc = arc;
    if (f.fpOrig === fp && f.nextEnt !== -1) {
      if (f.ord > this.targetBeforeCurrentLength) {
        f.rewind();
      }
      lassert(() => length === f.prefix);
    } else {
      f.nextEnt = -1;
      f.prefix = length;
      f.state.termBlockOrd = 0;
      f.fpOrig = f.fp = fp;
      f.lastSubFP = -1;
    }

    return f;
  }

  // asserts only
  private clearEOF(): boolean {
    this.eof = false;
    return true;
  }

  // asserts only
  private setEOF(): boolean {
    this.eof = true;
    return true;
  }

  protected override seekExactTerm(target: BytesRef): boolean {
    if (this.fr.index === null) {
      throw new IllegalStateException("terms index was not loaded");
    }

    this.termB.grow(1 + target.length);

    lassert(() => this.clearEOF());

    let arc: FSTArc<BytesRef>;
    let targetUpto: number;
    let output: BytesRef;

    this.targetBeforeCurrentLength = this.currentFrame.ord;

    if (this.currentFrame !== this.staticFrame) {
      // We are already seek'd; find the common prefix of new seek term vs current term and re-use the corresponding
      // seek state. For example, if app first seeks to foobar, then seeks to foobaz, we can re-use the seek state
      // for the first 5 bytes.

      arc = this.arcs[0]!;
      lassert(() => arc.isFinal());
      output = arc.output;
      targetUpto = 0;

      let lastFrame = this.stack[0]!;
      lassert(() => this.validIndexPrefix <= this.termB.length());

      const targetLimit = Math.min(target.length, this.validIndexPrefix);

      let cmp = 0;

      // First compare up to valid seek frames:
      while (targetUpto < targetLimit) {
        cmp = (this.termB.byteAt(targetUpto) & 0xff) - (target.bytes[target.offset + targetUpto]! & 0xff);
        if (cmp !== 0) {
          break;
        }
        arc = this.arcs[1 + targetUpto]!;
        lassert(
          () => arc.label === (target.bytes[target.offset + targetUpto]! & 0xff),
          () => "arc.label=" + arc.label + " targetLabel=" + (target.bytes[target.offset + targetUpto]! & 0xff),
        );
        if (arc.output !== Lucene40BlockTreeTermsReader.NO_OUTPUT) {
          output = Lucene40BlockTreeTermsReader.FST_OUTPUTS.add(output, arc.output);
        }
        if (arc.isFinal()) {
          lastFrame = this.stack[1 + lastFrame.ord]!;
        }
        targetUpto++;
      }

      if (cmp === 0) {
        const targetUptoMid = targetUpto;

        // Second compare the rest of the term, but don't save arc/output/frame; we only do this to find out if the
        // target term is before, equal or after the current term
        const targetLimit2 = Math.min(target.length, this.termB.length());
        while (targetUpto < targetLimit2) {
          cmp = (this.termB.byteAt(targetUpto) & 0xff) - (target.bytes[target.offset + targetUpto]! & 0xff);
          if (cmp !== 0) {
            break;
          }
          targetUpto++;
        }

        if (cmp === 0) {
          cmp = this.termB.length() - target.length;
        }
        targetUpto = targetUptoMid;
      }

      if (cmp < 0) {
        // Common case: target term is after current term, ie, app is seeking multiple terms in sorted order
        this.currentFrame = lastFrame;
      } else if (cmp > 0) {
        // Uncommon case: target term is before current term; this means we can keep the currentFrame but we must
        // rewind it (so we scan from the start)
        this.targetBeforeCurrentLength = lastFrame.ord;
        this.currentFrame = lastFrame;
        this.currentFrame.rewind();
      } else {
        // Target is exactly the same as current term
        lassert(() => this.termB.length() === target.length);
        if (this.termExists) {
          return true;
        }
      }
    } else {
      this.targetBeforeCurrentLength = -1;
      arc = this.fr.index.getFirstArc(this.arcs[0]!);

      // Empty string prefix must have an output (block) in the index!
      lassert(() => arc.isFinal());
      lassert(() => arc.output !== null);

      output = arc.output;

      this.currentFrame = this.staticFrame;

      targetUpto = 0;
      this.currentFrame = this.pushFrame(arc, Lucene40BlockTreeTermsReader.FST_OUTPUTS.add(output, arc.nextFinalOutput), 0);
    }

    // We are done sharing the common prefix with the incoming target and where we are currently seek'd; now continue
    // walking the index:
    while (targetUpto < target.length) {
      const targetLabel = target.bytes[target.offset + targetUpto]! & 0xff;

      const nextArc = this.fr.index.findTargetArc(targetLabel, arc, this.getArc(1 + targetUpto), this.fstReader!);

      if (nextArc === null) {
        // Index is exhausted
        this.validIndexPrefix = this.currentFrame.prefix;

        this.currentFrame.scanToFloorFrame(target);

        if (!this.currentFrame.hasTerms) {
          this.termExists = false;
          this.termB.setByteAt(targetUpto, targetLabel);
          this.termB.setLength(1 + targetUpto);
          return false;
        }

        this.currentFrame.loadBlock();

        const result = this.currentFrame.scanToTerm(target, true);
        return result === TermsEnumSeekStatus.FOUND;
      } else {
        // Follow this arc
        arc = nextArc;
        this.termB.setByteAt(targetUpto, targetLabel);
        // Aggregate output as we go:
        lassert(() => arc.output !== null);
        if (arc.output !== Lucene40BlockTreeTermsReader.NO_OUTPUT) {
          output = Lucene40BlockTreeTermsReader.FST_OUTPUTS.add(output, arc.output);
        }

        targetUpto++;

        if (arc.isFinal()) {
          this.currentFrame = this.pushFrame(arc, Lucene40BlockTreeTermsReader.FST_OUTPUTS.add(output, arc.nextFinalOutput), targetUpto);
        }
      }
    }

    this.validIndexPrefix = this.currentFrame.prefix;

    this.currentFrame.scanToFloorFrame(target);

    // Target term is entirely contained in the index:
    if (!this.currentFrame.hasTerms) {
      this.termExists = false;
      this.termB.setLength(targetUpto);
      return false;
    }

    this.currentFrame.loadBlock();

    const result = this.currentFrame.scanToTerm(target, true);
    return result === TermsEnumSeekStatus.FOUND;
  }

  seekCeil(target: BytesRef): TermsEnumSeekStatus {
    if (this.fr.index === null) {
      throw new IllegalStateException("terms index was not loaded");
    }

    this.termB.grow(1 + target.length);

    lassert(() => this.clearEOF());

    let arc: FSTArc<BytesRef>;
    let targetUpto: number;
    let output: BytesRef;

    this.targetBeforeCurrentLength = this.currentFrame.ord;

    if (this.currentFrame !== this.staticFrame) {
      // We are already seek'd; find the common prefix of new seek term vs current term and re-use the corresponding
      // seek state. For example, if app first seeks to foobar, then seeks to foobaz, we can re-use the seek state
      // for the first 5 bytes.

      arc = this.arcs[0]!;
      lassert(() => arc.isFinal());
      output = arc.output;
      targetUpto = 0;

      let lastFrame = this.stack[0]!;
      lassert(() => this.validIndexPrefix <= this.termB.length());

      const targetLimit = Math.min(target.length, this.validIndexPrefix);

      let cmp = 0;

      // First compare up to valid seek frames:
      while (targetUpto < targetLimit) {
        cmp = (this.termB.byteAt(targetUpto) & 0xff) - (target.bytes[target.offset + targetUpto]! & 0xff);
        if (cmp !== 0) {
          break;
        }
        arc = this.arcs[1 + targetUpto]!;
        lassert(
          () => arc.label === (target.bytes[target.offset + targetUpto]! & 0xff),
          () => "arc.label=" + arc.label + " targetLabel=" + (target.bytes[target.offset + targetUpto]! & 0xff),
        );
        if (arc.output !== Lucene40BlockTreeTermsReader.NO_OUTPUT) {
          output = Lucene40BlockTreeTermsReader.FST_OUTPUTS.add(output, arc.output);
        }
        if (arc.isFinal()) {
          lastFrame = this.stack[1 + lastFrame.ord]!;
        }
        targetUpto++;
      }

      if (cmp === 0) {
        const targetUptoMid = targetUpto;
        // Second compare the rest of the term, but don't save arc/output/frame:
        const targetLimit2 = Math.min(target.length, this.termB.length());
        while (targetUpto < targetLimit2) {
          cmp = (this.termB.byteAt(targetUpto) & 0xff) - (target.bytes[target.offset + targetUpto]! & 0xff);
          if (cmp !== 0) {
            break;
          }
          targetUpto++;
        }

        if (cmp === 0) {
          cmp = this.termB.length() - target.length;
        }
        targetUpto = targetUptoMid;
      }

      if (cmp < 0) {
        // Common case: target term is after current term, ie, app is seeking multiple terms in sorted order
        this.currentFrame = lastFrame;
      } else if (cmp > 0) {
        // Uncommon case: target term is before current term; this means we can keep the currentFrame but we must
        // rewind it (so we scan from the start)
        this.targetBeforeCurrentLength = 0;
        this.currentFrame = lastFrame;
        this.currentFrame.rewind();
      } else {
        // Target is exactly the same as current term
        lassert(() => this.termB.length() === target.length);
        if (this.termExists) {
          return TermsEnumSeekStatus.FOUND;
        }
      }
    } else {
      this.targetBeforeCurrentLength = -1;
      arc = this.fr.index.getFirstArc(this.arcs[0]!);

      // Empty string prefix must have an output (block) in the index!
      lassert(() => arc.isFinal());
      lassert(() => arc.output !== null);

      output = arc.output;

      this.currentFrame = this.staticFrame;

      targetUpto = 0;
      this.currentFrame = this.pushFrame(arc, Lucene40BlockTreeTermsReader.FST_OUTPUTS.add(output, arc.nextFinalOutput), 0);
    }

    // We are done sharing the common prefix with the incoming target and where we are currently seek'd; now continue
    // walking the index:
    while (targetUpto < target.length) {
      const targetLabel = target.bytes[target.offset + targetUpto]! & 0xff;

      const nextArc = this.fr.index.findTargetArc(targetLabel, arc, this.getArc(1 + targetUpto), this.fstReader!);

      if (nextArc === null) {
        // Index is exhausted
        this.validIndexPrefix = this.currentFrame.prefix;

        this.currentFrame.scanToFloorFrame(target);

        this.currentFrame.loadBlock();

        const result = this.currentFrame.scanToTerm(target, false);
        if (result === TermsEnumSeekStatus.END) {
          this.termB.copyBytes(target);
          this.termExists = false;

          if (this.next() !== null) {
            return TermsEnumSeekStatus.NOT_FOUND;
          } else {
            return TermsEnumSeekStatus.END;
          }
        } else {
          return result;
        }
      } else {
        // Follow this arc
        this.termB.setByteAt(targetUpto, targetLabel);
        arc = nextArc;
        // Aggregate output as we go:
        lassert(() => arc.output !== null);
        if (arc.output !== Lucene40BlockTreeTermsReader.NO_OUTPUT) {
          output = Lucene40BlockTreeTermsReader.FST_OUTPUTS.add(output, arc.output);
        }

        targetUpto++;

        if (arc.isFinal()) {
          this.currentFrame = this.pushFrame(arc, Lucene40BlockTreeTermsReader.FST_OUTPUTS.add(output, arc.nextFinalOutput), targetUpto);
        }
      }
    }

    this.validIndexPrefix = this.currentFrame.prefix;

    this.currentFrame.scanToFloorFrame(target);

    this.currentFrame.loadBlock();

    const result = this.currentFrame.scanToTerm(target, false);

    if (result === TermsEnumSeekStatus.END) {
      this.termB.copyBytes(target);
      this.termExists = false;
      if (this.next() !== null) {
        return TermsEnumSeekStatus.NOT_FOUND;
      } else {
        return TermsEnumSeekStatus.END;
      }
    } else {
      return result;
    }
  }

  /**
   * Decodes only the term bytes of the next term. If caller then asks for metadata, ie docFreq, totalTermFreq or
   * pulls a D/&PEnum, we then (lazily) decode all metadata up to the current term.
   */
  next(): BytesRef | null {
    if (this.in_ === null) {
      // Fresh TermsEnum; seek to first term:
      let arc: FSTArc<BytesRef> | null;
      if (this.fr.index !== null) {
        arc = this.fr.index.getFirstArc(this.arcs[0]!);
        // Empty string prefix must have an output in the index!
        lassert(() => arc!.isFinal());
      } else {
        arc = null;
      }
      this.currentFrame = this.pushFrame(arc, this.fr.rootCode, 0);
      this.currentFrame.loadBlock();
    }

    this.targetBeforeCurrentLength = this.currentFrame.ord;

    lassert(() => !this.eof);

    if (this.currentFrame === this.staticFrame) {
      // If seek was previously called and the term was cached, or seek(TermState) was called, usually caller is
      // just going to pull a D/&PEnum or get docFreq, etc. But, if they then call next(), this method catches up all
      // internal state so next() works properly:
      const result = this.seekExactTerm(this.termB.get());
      lassert(() => result);
    }

    // Pop finished blocks
    while (this.currentFrame.nextEnt === this.currentFrame.entCount) {
      if (!this.currentFrame.isLastInFloor) {
        this.currentFrame.loadNextFloorBlock();
      } else {
        if (this.currentFrame.ord === 0) {
          lassert(() => this.setEOF());
          this.termB.clear();
          this.validIndexPrefix = 0;
          this.currentFrame.rewind();
          this.termExists = false;
          return null;
        }
        const lastFP = this.currentFrame.fpOrig;
        this.currentFrame = this.stack[this.currentFrame.ord - 1]!;

        if (this.currentFrame.nextEnt === -1 || this.currentFrame.lastSubFP !== lastFP) {
          // We popped into a frame that's not loaded yet or not scan'd to the right entry
          this.currentFrame.scanToFloorFrame(this.termB.get());
          this.currentFrame.loadBlock();
          this.currentFrame.scanToSubBlock(lastFP);
        }

        // Note that the seek state (last seek) has been invalidated beyond this depth
        this.validIndexPrefix = Math.min(this.validIndexPrefix, this.currentFrame.prefix);
      }
    }

    for (;;) {
      if (this.currentFrame.next()) {
        // Push to new block:
        this.currentFrame = this.pushFrameFP(null, this.currentFrame.lastSubFP, this.termB.length());
        // This is a "next" frame -- even if it's floor'd we must pretend it isn't so we don't try to scan to the
        // right floor frame:
        this.currentFrame.isFloor = false;
        this.currentFrame.loadBlock();
      } else {
        return this.termB.get();
      }
    }
  }

  term(): BytesRef {
    lassert(() => !this.eof);
    return this.termB.get();
  }

  docFreq(): number {
    lassert(() => !this.eof);
    this.currentFrame.decodeMetaData();
    return this.currentFrame.state.docFreq;
  }

  totalTermFreq(): number {
    lassert(() => !this.eof);
    this.currentFrame.decodeMetaData();
    return this.currentFrame.state.totalTermFreq;
  }

  postings(skipDocs: Bits | null, reuse: PostingsEnum | null, flags: number = PostingsEnum.FREQS): PostingsEnum {
    if (PostingsEnum.featureRequested(flags, OLD_NULL_SEMANTICS) && this.fr.fieldInfo.getIndexOptions() < IndexOptions.DOCS_AND_FREQS_AND_POSITIONS) {
      // Positions were not indexed:
      return null as unknown as PostingsEnum;
    }

    lassert(() => !this.eof);
    this.currentFrame.decodeMetaData();
    return this.fr.parent.postingsReader.postings(this.fr.fieldInfo, this.currentFrame.state, skipDocs, reuse, flags);
  }

  protected override seekExactState(target: BytesRef, otherState: TermState): void {
    lassert(() => this.clearEOF());
    if (target.compareTo(this.termB.get()) !== 0 || !this.termExists) {
      lassert(() => otherState !== null && otherState instanceof BlockTermState);
      this.currentFrame = this.staticFrame;
      this.currentFrame.state.copyFrom(otherState);
      this.termB.copyBytes(target);
      this.currentFrame.metaDataUpto = this.currentFrame.getTermBlockOrd();
      lassert(() => this.currentFrame.metaDataUpto > 0);
      this.validIndexPrefix = 0;
    }
  }

  override termState(): TermState {
    lassert(() => !this.eof);
    this.currentFrame.decodeMetaData();
    return this.currentFrame.state.clone();
  }

  protected seekExactOrd(_ord: number): void {
    throw new UnsupportedOperationException();
  }

  ord(): number {
    throw new UnsupportedOperationException();
  }
}
