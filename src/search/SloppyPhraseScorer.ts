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

// Port of org.apache.lucene.search.SloppyPhraseScorer (Lucene 5.2.1). Java floats are rounded with Math.fround.
// Deviation: Java HashMap/HashSet keyed by Term use a string key (field + bytes) here, since TS has no value-equality maps.

import type { Term } from "../index/Term.js";
import { FixedBitSet } from "../util/FixedBitSet.js";
import { ConjunctionDISI } from "./ConjunctionDISI.js";
import { DocIdSetIterator } from "./DocIdSetIterator.js";
import type { PostingsAndFreq } from "./PhraseQuery.js";
import { PhrasePositions } from "./PhrasePositions.js";
import { PhraseQueue } from "./PhraseQueue.js";
import { Scorer } from "./Scorer.js";
import type { SimScorer } from "./similarities/Similarity.js";
import { TwoPhaseIterator } from "./TwoPhaseIterator.js";
import type { Weight } from "./Weight.js";

const termKey = (t: Term): string => t.field() + "\u0000" + t.bytes().toString();

interface RptTerm {
  readonly term: Term;
  readonly ord: number;
}

/** Scorer for sloppy phrase queries (slop > 0). */
export class SloppyPhraseScorer extends Scorer {
  private readonly conjunction: ConjunctionDISI;
  private readonly phrasePositions: PhrasePositions[];

  private sloppyFreq_ = 0; // phrase frequency in current doc as computed by phraseFreq().
  private readonly docScorer: SimScorer;
  private readonly slop: number;
  private readonly numPostings: number;
  private readonly pq: PhraseQueue; // for advancing min position

  private end = 0; // current largest phrase position

  private hasRpts = false; // flag indicating that there are repetitions (as checked in first candidate doc)
  private checkedRpts = false; // flag to only check for repetitions in first candidate doc
  private hasMultiTermRpts = false;
  private rptGroups: PhrasePositions[][] = []; // in each group are PPs that repeats each other (i.e. same term), sorted by (query) offset
  private rptStack: PhrasePositions[] = []; // temporary stack for switching colliding repeating pps

  private numMatches = 0;
  readonly needsScores: boolean;

  constructor(weight: Weight, postings: readonly PostingsAndFreq[], slop: number, docScorer: SimScorer, needsScores: boolean) {
    super(weight);
    this.docScorer = docScorer;
    this.needsScores = needsScores;
    this.slop = slop;
    this.numPostings = postings === null ? 0 : postings.length;
    this.pq = new PhraseQueue(postings.length);
    const iterators: DocIdSetIterator[] = new Array<DocIdSetIterator>(postings.length);
    this.phrasePositions = new Array<PhrasePositions>(postings.length);
    for (let i = 0; i < postings.length; ++i) {
      iterators[i] = postings[i]!.postings;
      this.phrasePositions[i] = new PhrasePositions(postings[i]!.postings, postings[i]!.position, i, postings[i]!.terms);
    }
    this.conjunction = ConjunctionDISI.intersect(iterators);
  }

  /** Score a candidate doc for all slop-valid position-combinations (matches) encountered while traversing/hopping the PhrasePositions. */
  private phraseFreq(): number {
    if (!this.initPhrasePositions()) {
      return 0.0;
    }
    let freq = 0.0;
    this.numMatches = 0;
    let pp = this.pq.pop()!;
    let matchLength = this.end - pp.position;
    let next = this.pq.top()!.position;
    while (this.advancePP(pp)) {
      if (this.hasRpts && !this.advanceRpts(pp)) {
        break; // pps exhausted
      }
      if (pp.position > next) {
        // done minimizing current match-length
        if (matchLength <= this.slop) {
          freq = Math.fround(freq + this.docScorer.computeSlopFactor(matchLength)); // score match
          this.numMatches++;
          if (!this.needsScores) {
            return freq;
          }
        }
        this.pq.add(pp);
        pp = this.pq.pop()!;
        next = this.pq.top()!.position;
        matchLength = this.end - pp.position;
      } else {
        const matchLength2 = this.end - pp.position;
        if (matchLength2 < matchLength) {
          matchLength = matchLength2;
        }
      }
    }
    if (matchLength <= this.slop) {
      freq = Math.fround(freq + this.docScorer.computeSlopFactor(matchLength)); // score match
      this.numMatches++;
    }
    return freq;
  }

  /** advance a PhrasePosition and update 'end', return false if exhausted */
  private advancePP(pp: PhrasePositions): boolean {
    if (!pp.nextPosition()) {
      return false;
    }
    if (pp.position > this.end) {
      this.end = pp.position;
    }
    return true;
  }

  /** pp was just advanced. If that caused a repeater collision, resolve by advancing the lesser of the two colliding pps. Note that there can be more than one collisions in the same pp. */
  private advanceRpts(pp: PhrasePositions): boolean {
    if (pp.rptGroup < 0) {
      return true; // not a repeater
    }
    const rg = this.rptGroups[pp.rptGroup]!;
    let bits = new FixedBitSet(rg.length); // for re-queuing after collisions are resolved
    const k0 = pp.rptInd;
    let k: number;
    while ((k = this.collide(pp)) >= 0) {
      pp = this.lesser(pp, rg[k]!); // always advance the lesser of the (only) two colliding pps
      if (!this.advancePP(pp)) {
        return false; // exhausted
      }
      if (k !== k0) {
        // careful: mark only those currently in the queue
        bits = FixedBitSet.ensureCapacity(bits, k);
        bits.set(k); // mark that pp2 need to be re-queued
      }
    }
    // collisions resolved, now re-queue
    // empty (partially) the queue until seeing all pps advanced for resolving collisions
    let n = 0;
    // TODO would be good if we can avoid calling cardinality() in each iteration!
    const numBits = bits.length(); // larges bit we set
    while (bits.cardinality() > 0) {
      const pp2 = this.pq.pop()!;
      this.rptStack[n++] = pp2;
      if (pp2.rptGroup >= 0 && pp2.rptInd < numBits && bits.get(pp2.rptInd)) {
        bits.clear(pp2.rptInd);
      }
    }
    // add back to queue
    for (let i = n - 1; i >= 0; i--) {
      this.pq.add(this.rptStack[i]!);
    }
    return true;
  }

  /** compare two pps, but only by position and offset */
  private lesser(pp: PhrasePositions, pp2: PhrasePositions): PhrasePositions {
    if (pp.position < pp2.position || (pp.position === pp2.position && pp.offset < pp2.offset)) {
      return pp;
    }
    return pp2;
  }

  /** index of a pp2 colliding with pp, or -1 if none */
  private collide(pp: PhrasePositions): number {
    const tpPos = this.tpPos(pp);
    const rg = this.rptGroups[pp.rptGroup]!;
    for (let i = 0; i < rg.length; i++) {
      const pp2 = rg[i]!;
      if (pp2 !== pp && this.tpPos(pp2) === tpPos) {
        return pp2.rptInd;
      }
    }
    return -1;
  }

  /** Initialize PhrasePositions in place. A one time initialization for this scorer (on first doc matching all terms). */
  private initPhrasePositions(): boolean {
    this.end = -2147483648;
    if (!this.checkedRpts) {
      return this.initFirstTime();
    }
    if (!this.hasRpts) {
      this.initSimple();
      return true; // PPs available
    }
    return this.initComplex();
  }

  /** no repeats: simplest case, and most common. It is important to keep this piece of the code simple and efficient */
  private initSimple(): void {
    this.pq.clear();
    // position pps and build queue from list
    for (const pp of this.phrasePositions) {
      pp.firstPosition();
      if (pp.position > this.end) {
        this.end = pp.position;
      }
      this.pq.add(pp);
    }
  }

  /** with repeats: not so simple. */
  private initComplex(): boolean {
    this.placeFirstPositions();
    if (!this.advanceRepeatGroups()) {
      return false; // PPs exhausted
    }
    this.fillQueue();
    return true; // PPs available
  }

  /** move all PPs to their first position */
  private placeFirstPositions(): void {
    for (const pp of this.phrasePositions) {
      pp.firstPosition();
    }
  }

  /** Fill the queue (all pps are already placed) */
  private fillQueue(): void {
    this.pq.clear();
    for (const pp of this.phrasePositions) {
      // iterate cyclic list: done once handled max
      if (pp.position > this.end) {
        this.end = pp.position;
      }
      this.pq.add(pp);
    }
  }

  /** At initialization (each doc), each repetition group is sorted by (query) offset. This provides the start condition: no collisions. */
  private advanceRepeatGroups(): boolean {
    for (const rg of this.rptGroups) {
      if (this.hasMultiTermRpts) {
        // more involved, some may not collide
        let incr: number;
        for (let i = 0; i < rg.length; i += incr) {
          incr = 1;
          const pp = rg[i]!;
          let k: number;
          while ((k = this.collide(pp)) >= 0) {
            const pp2 = this.lesser(pp, rg[k]!);
            if (!this.advancePP(pp2)) {
              // at initialization always advance pp with higher offset
              return false; // exhausted
            }
            if (pp2.rptInd < i) {
              // should not happen?
              incr = 0;
              break;
            }
          }
        }
      } else {
        // simple: only one of the PPs in the group may collide... the loop advances later ones
        for (let j = 1; j < rg.length; j++) {
          for (let k = 0; k < j; k++) {
            if (!rg[j]!.nextPosition()) {
              return false; // PPs exhausted
            }
          }
        }
      }
    }
    return true; // PPs available
  }

  /** initialize with checking for repeats. Heavy work, but done only for the first candidate doc. */
  private initFirstTime(): boolean {
    this.checkedRpts = true;
    this.placeFirstPositions();

    const rptTerms = this.repeatingTerms();
    this.hasRpts = rptTerms.size > 0;

    if (this.hasRpts) {
      this.rptStack = new Array<PhrasePositions>(this.numPostings); // needed with repetitions
      const rgs = this.gatherRptGroups(rptTerms);
      this.sortRptGroups(rgs);
      if (!this.advanceRepeatGroups()) {
        return false; // PPs exhausted
      }
    }

    this.fillQueue();
    return true; // PPs available
  }

  /** sort each repetition group by (query) offset. Done only once (at first doc) and allows to initialize faster for each doc. */
  private sortRptGroups(rgs: PhrasePositions[][]): void {
    this.rptGroups = new Array<PhrasePositions[]>(rgs.length);
    for (let i = 0; i < this.rptGroups.length; i++) {
      const rg = [...rgs[i]!];
      rg.sort((pp1, pp2) => pp1.offset - pp2.offset);
      this.rptGroups[i] = rg;
      for (let j = 0; j < rg.length; j++) {
        rg[j]!.rptInd = j; // we use this index for efficient re-queuing
      }
    }
  }

  /** Detect repetition groups. Done once - for first doc */
  private gatherRptGroups(rptTerms: Map<string, RptTerm>): PhrasePositions[][] {
    const rpp = this.repeatingPPs(rptTerms);
    const res: PhrasePositions[][] = [];
    if (!this.hasMultiTermRpts) {
      // simpler - no multi-terms - can base on positions in first doc
      for (let i = 0; i < rpp.length; i++) {
        const pp = rpp[i]!;
        if (pp.rptGroup >= 0) continue; // already marked as a repetition
        const tpPos = this.tpPos(pp);
        for (let j = i + 1; j < rpp.length; j++) {
          const pp2 = rpp[j]!;
          if (
            pp2.rptGroup >= 0 || // already marked as a repetition
            pp2.offset === pp.offset || // not a repetition: two PPs are originally in same offset in the query!
            this.tpPos(pp2) !== tpPos
          ) {
            // not a repetition
            continue;
          }
          // a repetition
          let g = pp.rptGroup;
          if (g < 0) {
            g = res.length;
            pp.rptGroup = g;
            res.push([pp]);
          }
          pp2.rptGroup = g;
          res[g]!.push(pp2);
        }
      }
    } else {
      // more involved - has multi-terms
      const tmp: Array<Set<PhrasePositions>> = [];
      const bb = this.ppTermsBitSets(rpp, rptTerms);
      this.unionTermGroups(bb);
      const tg = this.termGroups(rptTerms, bb);
      const distinctGroupIDs = new Set<number>(tg.values());
      for (let i = 0; i < distinctGroupIDs.size; i++) {
        tmp.push(new Set<PhrasePositions>());
      }
      for (const pp of rpp) {
        for (const t of pp.terms!) {
          if (rptTerms.has(termKey(t))) {
            const g = tg.get(termKey(t))!;
            tmp[g]!.add(pp);
            pp.rptGroup = g;
          }
        }
      }
      for (const hs of tmp) {
        res.push([...hs]);
      }
    }
    return res;
  }

  /** Actual position in doc of a PhrasePosition, relies on that position = tpPos - offset) */
  private tpPos(pp: PhrasePositions): number {
    return pp.position + pp.offset;
  }

  /** find repeating terms and assign them ordinal values */
  private repeatingTerms(): Map<string, RptTerm> {
    const tord = new Map<string, RptTerm>();
    const tcnt = new Map<string, number>();
    for (const pp of this.phrasePositions) {
      for (const t of pp.terms!) {
        const k = termKey(t);
        const cnt0 = tcnt.get(k);
        const cnt = cnt0 === undefined ? 1 : 1 + cnt0;
        tcnt.set(k, cnt);
        if (cnt === 2) {
          tord.set(k, { term: t, ord: tord.size });
        }
      }
    }
    return tord;
  }

  /** find repeating pps, and for each, if has multi-terms, update this.hasMultiTermRpts */
  private repeatingPPs(rptTerms: Map<string, RptTerm>): PhrasePositions[] {
    const rp: PhrasePositions[] = [];
    for (const pp of this.phrasePositions) {
      for (const t of pp.terms!) {
        if (rptTerms.has(termKey(t))) {
          rp.push(pp);
          this.hasMultiTermRpts = this.hasMultiTermRpts || pp.terms!.length > 1;
          break;
        }
      }
    }
    return rp;
  }

  /** bit-sets - for each repeating pp, for each of its repeating terms, the term ordinal values is set */
  private ppTermsBitSets(rpp: PhrasePositions[], tord: Map<string, RptTerm>): FixedBitSet[] {
    const bb: FixedBitSet[] = [];
    for (const pp of rpp) {
      const b = new FixedBitSet(tord.size);
      for (const t of pp.terms!) {
        const o = tord.get(termKey(t));
        if (o !== undefined) {
          b.set(o.ord);
        }
      }
      bb.push(b);
    }
    return bb;
  }

  /** union (term group) bit-sets until they are disjoint (O(n^2)), and each group have different terms */
  private unionTermGroups(bb: FixedBitSet[]): void {
    let incr: number;
    for (let i = 0; i < bb.length - 1; i += incr) {
      incr = 1;
      let j = i + 1;
      while (j < bb.length) {
        if (bb[i]!.intersects(bb[j]!)) {
          const o = bb[j]!;
          for (let ord = o.nextSetBit(0); ord !== DocIdSetIterator.NO_MORE_DOCS; ord = ord + 1 >= o.length() ? DocIdSetIterator.NO_MORE_DOCS : o.nextSetBit(ord + 1)) {
            bb[i]!.set(ord);
          }
          bb.splice(j, 1);
          incr = 0;
        } else {
          ++j;
        }
      }
    }
  }

  /** map each term to the single group that contains it */
  private termGroups(tord: Map<string, RptTerm>, bb: FixedBitSet[]): Map<string, number> {
    const tg = new Map<string, number>();
    const t = [...tord.values()].map((x) => x.term);
    for (let i = 0; i < bb.length; i++) {
      // i is the group no.
      const bits = bb[i]!;
      for (let ord = bits.nextSetBit(0); ord !== DocIdSetIterator.NO_MORE_DOCS; ord = ord + 1 >= bits.length() ? DocIdSetIterator.NO_MORE_DOCS : bits.nextSetBit(ord + 1)) {
        tg.set(termKey(t[ord]!), i);
      }
    }
    return tg;
  }

  freq(): number {
    return this.numMatches;
  }

  /** @internal package-private in Java */
  sloppyFreq(): number {
    return this.sloppyFreq_;
  }

  docID(): number {
    return this.conjunction.docID();
  }

  nextDoc(): number {
    let doc: number;
    for (doc = this.conjunction.nextDoc(); doc !== DocIdSetIterator.NO_MORE_DOCS; doc = this.conjunction.nextDoc()) {
      this.sloppyFreq_ = this.phraseFreq(); // check for phrase
      if (this.sloppyFreq_ !== 0) {
        break;
      }
    }
    return doc;
  }

  score(): number {
    return this.docScorer.score(this.docID(), this.sloppyFreq_);
  }

  advance(target: number): number {
    let doc: number;
    for (doc = this.conjunction.advance(target); doc !== DocIdSetIterator.NO_MORE_DOCS; doc = this.conjunction.nextDoc()) {
      this.sloppyFreq_ = this.phraseFreq(); // check for phrase
      if (this.sloppyFreq_ !== 0) {
        break;
      }
    }
    return doc;
  }

  cost(): number {
    return this.conjunction.cost();
  }

  override toString(): string {
    return "scorer(" + this.weight + ")";
  }

  override asTwoPhaseIterator(): TwoPhaseIterator {
    const self = this;
    return new (class extends TwoPhaseIterator {
      constructor() {
        super(self.conjunction);
      }

      matches(): boolean {
        self.sloppyFreq_ = self.phraseFreq(); // check for phrase
        return self.sloppyFreq_ !== 0;
      }
    })();
  }
}
