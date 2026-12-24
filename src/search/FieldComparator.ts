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
// Port of org.apache.lucene.search.FieldComparator + SimpleFieldComparator (Lucene 5.2.1). Java floats are rounded with Math.fround.
// Deviations: long values are bigint, the other numeric values are number; Comparable.compareTo is `compareValues` on number/bigint/BytesRef.

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { DocValues } from "../index/DocValues.js";
import type { BinaryDocValues } from "../index/BinaryDocValues.js";
import type { NumericDocValues } from "../index/NumericDocValues.js";
import type { SortedDocValues } from "../index/SortedDocValues.js";
import { lassert } from "../util/assertions.js";
import { Bits } from "../util/Bits.js";
import { BytesRef } from "../util/BytesRef.js";
import { BytesRefBuilder } from "../util/BytesRefBuilder.js";
import { Double, Float } from "../util/JavaNumbers.js";
import type { LeafFieldComparator } from "./LeafFieldComparator.js";
import { ScoreCachingWrappingScorer } from "./ScoreCachingWrappingScorer.js";
import type { Scorer } from "./Scorer.js";

/** Double.compare */
export function doubleCompare(a: number, b: number): number {
  if (a < b) return -1;
  if (a > b) return 1;
  const x = Double.doubleToLongBits(a);
  const y = Double.doubleToLongBits(b);
  return x === y ? 0 : x < y ? -1 : 1;
}

/** Float.compare */
export function floatCompare(a: number, b: number): number {
  if (a < b) return -1;
  if (a > b) return 1;
  const x = Float.floatToIntBits(a);
  const y = Float.floatToIntBits(b);
  return x === y ? 0 : x < y ? -1 : 1;
}

function intCompare(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function longCompare(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Expert: a FieldComparator compares hits so as to determine their sort order when collecting the top results with {@link TopFieldCollector}.
 */
export abstract class FieldComparator<T> {
  /** Compare hit at slot1 with hit at slot2. */
  abstract compare(slot1: number, slot2: number): number;

  /** Record the top value, for future calls to {@link LeafFieldComparator#compareTop}. */
  abstract setTopValue(value: T): void;

  /** Return the actual value in the slot. */
  abstract value(slot: number): T;

  /** Get a per-segment {@link LeafFieldComparator} to collect the given {@link LeafReaderContext}. */
  abstract getLeafComparator(context: LeafReaderContext): LeafFieldComparator;

  /** Returns a negative integer if first is less than second, 0 if they are equal and a positive integer otherwise. */
  compareValues(first: T, second: T): number {
    if (first === null || first === undefined) {
      if (second === null || second === undefined) return 0;
      return -1;
    } else if (second === null || second === undefined) {
      return 1;
    }
    return FieldComparator.comparableCompare(first, second);
  }

  /** @internal Comparable.compareTo for the value types used by sort fields. */
  static comparableCompare(first: unknown, second: unknown): number {
    if (typeof first === "bigint") return longCompare(first, second as bigint);
    if (typeof first === "number") return doubleCompare(first, second as number);
    if (first instanceof BytesRef) return first.compareTo(second as BytesRef);
    throw new Error("cannot compare " + String(first));
  }

}

/** Base FieldComparator class for implementations that only need a per-segment comparator through {@link LeafFieldComparator}. */
export abstract class SimpleFieldComparator<T> extends FieldComparator<T> implements LeafFieldComparator {
  /** This method is called before collecting <code>context</code>. */
  protected abstract doSetNextReader(context: LeafReaderContext): void;

  abstract setBottom(slot: number): void;
  abstract compareBottom(doc: number): number;
  abstract compareTop(doc: number): number;
  abstract copy(slot: number, doc: number): void;

  getLeafComparator(context: LeafReaderContext): LeafFieldComparator {
    this.doSetNextReader(context);
    return this;
  }

  setScorer(_scorer: Scorer): void {}
}

/** Base FieldComparator class for numeric types */
export abstract class NumericComparator<T extends number | bigint> extends SimpleFieldComparator<T> {
  protected readonly missingValue: T | null;
  protected readonly field: string;
  protected docsWithField: Bits | null = null;
  protected currentReaderValues!: NumericDocValues;

  constructor(field: string, missingValue: T | null) {
    super();
    this.field = field;
    this.missingValue = missingValue;
  }

  protected doSetNextReader(context: LeafReaderContext): void {
    this.currentReaderValues = this.getNumericDocValues(context, this.field);
    if (this.missingValue !== null) {
      this.docsWithField = DocValues.getDocsWithField(context.reader(), this.field);
      // optimization to remove unneeded checks on the bit interface:
      if (this.docsWithField instanceof Bits.MatchAllBits) {
        this.docsWithField = null;
      }
    } else {
      this.docsWithField = null;
    }
  }

  /** Retrieves the NumericDocValues for the field in this segment */
  protected getNumericDocValues(context: LeafReaderContext, field: string): NumericDocValues {
    return DocValues.getNumeric(context.reader(), field);
  }
}

/** Parses field's values as double (using {@link org.apache.lucene.index.LeafReader#getNumericDocValues} and sorts by ascending value */
export class DoubleComparator extends NumericComparator<number> {
  private readonly values: Float64Array;
  private bottom = 0;
  private topValue = 0;

  constructor(numHits: number, field: string, missingValue: number | null) {
    super(field, missingValue);
    this.values = new Float64Array(numHits);
  }

  private read(doc: number): number {
    let v2 = Double.longBitsToDouble(this.currentReaderValues.get(doc));
    // Test for v2 == 0 to save Bits.get method call for the common case (doc has value and value is non-zero):
    if (this.docsWithField !== null && v2 === 0 && !this.docsWithField.get(doc)) {
      v2 = this.missingValue!;
    }
    return v2;
  }

  compare(slot1: number, slot2: number): number {
    return doubleCompare(this.values[slot1]!, this.values[slot2]!);
  }

  compareBottom(doc: number): number {
    return doubleCompare(this.bottom, this.read(doc));
  }

  copy(slot: number, doc: number): void {
    this.values[slot] = this.read(doc);
  }

  setBottom(slot: number): void {
    this.bottom = this.values[slot]!;
  }

  setTopValue(value: number): void {
    this.topValue = value;
  }

  value(slot: number): number {
    return this.values[slot]!;
  }

  compareTop(doc: number): number {
    return doubleCompare(this.topValue, this.read(doc));
  }
}

/** Parses field's values as float (using {@link org.apache.lucene.index.LeafReader#getNumericDocValues(String)} and sorts by ascending value */
export class FloatComparator extends NumericComparator<number> {
  private readonly values: Float32Array;
  private bottom = 0;
  private topValue = 0;

  constructor(numHits: number, field: string, missingValue: number | null) {
    super(field, missingValue === null ? null : Math.fround(missingValue));
    this.values = new Float32Array(numHits);
  }

  private read(doc: number): number {
    let v2 = Float.intBitsToFloat(Number(BigInt.asIntN(32, this.currentReaderValues.get(doc))));
    // Test for v2 == 0 to save Bits.get method call for the common case (doc has value and value is non-zero):
    if (this.docsWithField !== null && v2 === 0 && !this.docsWithField.get(doc)) {
      v2 = this.missingValue!;
    }
    return v2;
  }

  compare(slot1: number, slot2: number): number {
    return floatCompare(this.values[slot1]!, this.values[slot2]!);
  }

  compareBottom(doc: number): number {
    return floatCompare(this.bottom, this.read(doc));
  }

  copy(slot: number, doc: number): void {
    this.values[slot] = this.read(doc);
  }

  setBottom(slot: number): void {
    this.bottom = this.values[slot]!;
  }

  setTopValue(value: number): void {
    this.topValue = Math.fround(value);
  }

  value(slot: number): number {
    return this.values[slot]!;
  }

  compareTop(doc: number): number {
    return floatCompare(this.topValue, this.read(doc));
  }
}

/** Parses field's values as int (using {@link org.apache.lucene.index.LeafReader#getNumericDocValues(String)} and sorts by ascending value */
export class IntComparator extends NumericComparator<number> {
  private readonly values: Int32Array;
  private bottom = 0; // Value of bottom of queue
  private topValue = 0;

  constructor(numHits: number, field: string, missingValue: number | null) {
    super(field, missingValue === null ? null : missingValue | 0);
    this.values = new Int32Array(numHits);
  }

  private read(doc: number): number {
    let v2 = Number(BigInt.asIntN(32, this.currentReaderValues.get(doc)));
    // Test for v2 == 0 to save Bits.get method call for the common case (doc has value and value is non-zero):
    if (this.docsWithField !== null && v2 === 0 && !this.docsWithField.get(doc)) {
      v2 = this.missingValue!;
    }
    return v2;
  }

  compare(slot1: number, slot2: number): number {
    return intCompare(this.values[slot1]!, this.values[slot2]!);
  }

  compareBottom(doc: number): number {
    return intCompare(this.bottom, this.read(doc));
  }

  copy(slot: number, doc: number): void {
    this.values[slot] = this.read(doc);
  }

  setBottom(slot: number): void {
    this.bottom = this.values[slot]!;
  }

  setTopValue(value: number): void {
    this.topValue = value | 0;
  }

  value(slot: number): number {
    return this.values[slot]!;
  }

  compareTop(doc: number): number {
    return intCompare(this.topValue, this.read(doc));
  }
}

/** Parses field's values as long (using {@link org.apache.lucene.index.LeafReader#getNumericDocValues(String)} and sorts by ascending value */
export class LongComparator extends NumericComparator<bigint> {
  private readonly values: BigInt64Array;
  private bottom = 0n;
  private topValue = 0n;

  constructor(numHits: number, field: string, missingValue: bigint | null) {
    super(field, missingValue);
    this.values = new BigInt64Array(numHits);
  }

  private read(doc: number): bigint {
    let v2 = this.currentReaderValues.get(doc);
    // Test for v2 == 0 to save Bits.get method call for the common case (doc has value and value is non-zero):
    if (this.docsWithField !== null && v2 === 0n && !this.docsWithField.get(doc)) {
      v2 = this.missingValue!;
    }
    return v2;
  }

  compare(slot1: number, slot2: number): number {
    return longCompare(this.values[slot1]!, this.values[slot2]!);
  }

  compareBottom(doc: number): number {
    return longCompare(this.bottom, this.read(doc));
  }

  copy(slot: number, doc: number): void {
    this.values[slot] = this.read(doc);
  }

  setBottom(slot: number): void {
    this.bottom = this.values[slot]!;
  }

  setTopValue(value: bigint): void {
    this.topValue = value;
  }

  value(slot: number): bigint {
    return this.values[slot]!;
  }

  compareTop(doc: number): number {
    return longCompare(this.topValue, this.read(doc));
  }
}

/** Sorts by descending relevance. NOTE: if you are sorting only by descending relevance and then secondarily by ascending docID, performance is faster using {@link TopScoreDocCollector} directly (which {@link IndexSearcher#search} uses when no {@link Sort} is specified). */
export class RelevanceComparator extends FieldComparator<number> implements LeafFieldComparator {
  private readonly scores: Float32Array;
  private bottom = 0;
  private scorer!: Scorer;
  private topValue = 0;

  constructor(numHits: number) {
    super();
    this.scores = new Float32Array(numHits);
  }

  compare(slot1: number, slot2: number): number {
    return floatCompare(this.scores[slot2]!, this.scores[slot1]!);
  }

  compareBottom(_doc: number): number {
    const score = this.scorer.score();
    lassert(() => !Number.isNaN(score));
    return floatCompare(score, this.bottom);
  }

  copy(slot: number, _doc: number): void {
    this.scores[slot] = this.scorer.score();
    lassert(() => !Number.isNaN(this.scores[slot]!));
  }

  getLeafComparator(_context: LeafReaderContext): LeafFieldComparator {
    return this;
  }

  setBottom(slot: number): void {
    this.bottom = this.scores[slot]!;
  }

  setTopValue(value: number): void {
    this.topValue = Math.fround(value);
  }

  setScorer(scorer: Scorer): void {
    // wrap with a ScoreCachingWrappingScorer so that successive calls to score() will not incur score computation over and over again.
    if (!(scorer instanceof ScoreCachingWrappingScorer)) {
      this.scorer = new ScoreCachingWrappingScorer(scorer);
    } else {
      this.scorer = scorer;
    }
  }

  value(slot: number): number {
    return this.scores[slot]!;
  }

  // Override because we sort reverse of natural Float order:
  override compareValues(first: number, second: number): number {
    // Reversed intentionally because relevance by default sorts descending:
    return floatCompare(second, first);
  }

  compareTop(_doc: number): number {
    const docValue = this.scorer.score();
    lassert(() => !Number.isNaN(docValue));
    return floatCompare(docValue, this.topValue);
  }
}

/** Sorts by ascending docID */
export class DocComparator extends FieldComparator<number> implements LeafFieldComparator {
  private readonly docIDs: Int32Array;
  private docBase = 0;
  private bottom = 0;
  private topValue = 0;

  constructor(numHits: number) {
    super();
    this.docIDs = new Int32Array(numHits);
  }

  compare(slot1: number, slot2: number): number {
    // No overflow risk because docIDs are non-negative
    return this.docIDs[slot1]! - this.docIDs[slot2]!;
  }

  compareBottom(doc: number): number {
    // No overflow risk because docIDs are non-negative
    return this.bottom - (this.docBase + doc);
  }

  copy(slot: number, doc: number): void {
    this.docIDs[slot] = this.docBase + doc;
  }

  getLeafComparator(context: LeafReaderContext): LeafFieldComparator {
    // TODO: can we "map" our docIDs to the current reader? saves having to then subtract on every compare call
    this.docBase = context.docBase;
    return this;
  }

  setBottom(slot: number): void {
    this.bottom = this.docIDs[slot]!;
  }

  setTopValue(value: number): void {
    this.topValue = value;
  }

  value(slot: number): number {
    return this.docIDs[slot]!;
  }

  compareTop(doc: number): number {
    const docValue = this.docBase + doc;
    return intCompare(this.topValue, docValue);
  }

  setScorer(_scorer: Scorer): void {}
}

/** Sorts by field's natural Term sort order, using ordinals. */
export class TermOrdValComparator extends FieldComparator<BytesRef | null> implements LeafFieldComparator {
  /* Ords for each slot. */
  /** @internal */ readonly ords: Int32Array;
  /* Values for each slot. */
  /** @internal */ readonly values: Array<BytesRef | null>;
  private readonly tempBRs: Array<BytesRefBuilder | null>;
  /* Which reader last copied a value into the slot. */
  /** @internal */ readonly readerGen: Int32Array;
  /* Gen of current reader we are on. */
  /** @internal */ currentReaderGen = -1;
  /* Current reader's doc ord/values. */
  /** @internal */ termsIndex!: SortedDocValues;
  private readonly field: string;
  /* Bottom slot, or -1 if queue isn't full yet */
  /** @internal */ bottomSlot = -1;
  /* Bottom ord (same as ords[bottomSlot] once bottomSlot is set). */
  /** @internal */ bottomOrd = 0;
  /* True if current bottom slot matches the current reader. */
  /** @internal */ bottomSameReader = false;
  /* Bottom value (same as values[bottomSlot] once bottomSlot is set). */
  /** @internal */ bottomValue: BytesRef | null = null;
  /** Set by setTopValue. */
  /** @internal */ topValue: BytesRef | null = null;
  /** @internal */ topSameReader = false;
  /** @internal */ topOrd = 0;
  /** -1 if missing values are sorted first, 1 if they are sorted last */
  /** @internal */ readonly missingSortCmp: number;
  /** Which ordinal to use for a missing value. */
  /** @internal */ readonly missingOrd: number;

  /** Creates this, sorting missing values first. */
  constructor(numHits: number, field: string, sortMissingLast = false) {
    super();
    this.ords = new Int32Array(numHits);
    this.values = new Array<BytesRef | null>(numHits).fill(null);
    this.tempBRs = new Array<BytesRefBuilder | null>(numHits).fill(null);
    this.readerGen = new Int32Array(numHits);
    this.field = field;
    if (sortMissingLast) {
      this.missingSortCmp = 1;
      this.missingOrd = 2147483647;
    } else {
      this.missingSortCmp = -1;
      this.missingOrd = -1;
    }
  }

  compare(slot1: number, slot2: number): number {
    if (this.readerGen[slot1] === this.readerGen[slot2]) {
      return this.ords[slot1]! - this.ords[slot2]!;
    }

    const val1 = this.values[slot1]!;
    const val2 = this.values[slot2]!;
    if (val1 === null) {
      if (val2 === null) return 0;
      return this.missingSortCmp;
    } else if (val2 === null) {
      return -this.missingSortCmp;
    }
    return val1.compareTo(val2);
  }

  compareBottom(doc: number): number {
    lassert(() => this.bottomSlot !== -1);
    let docOrd = this.termsIndex.getOrd(doc);
    if (docOrd === -1) docOrd = this.missingOrd;
    if (this.bottomSameReader) {
      // ord is precisely comparable, even in the equal case
      return this.bottomOrd - docOrd;
    } else if (this.bottomOrd >= docOrd) {
      // the equals case always means bottom is > doc (because we set bottomOrd to the lower bound in setBottom):
      return 1;
    }
    return -1;
  }

  copy(slot: number, doc: number): void {
    let ord = this.termsIndex.getOrd(doc);
    if (ord === -1) {
      ord = this.missingOrd;
      this.values[slot] = null;
    } else {
      lassert(() => ord >= 0);
      if (this.tempBRs[slot] === null) this.tempBRs[slot] = new BytesRefBuilder();
      this.tempBRs[slot]!.copyBytes(this.termsIndex.lookupOrd(ord));
      this.values[slot] = this.tempBRs[slot]!.get();
    }
    this.ords[slot] = ord;
    this.readerGen[slot] = this.currentReaderGen;
  }

  /** Retrieves the SortedDocValues for the field in this segment */
  protected getSortedDocValues(context: LeafReaderContext, field: string): SortedDocValues {
    return DocValues.getSorted(context.reader(), field);
  }

  getLeafComparator(context: LeafReaderContext): LeafFieldComparator {
    this.termsIndex = this.getSortedDocValues(context, this.field);
    this.currentReaderGen++;

    if (this.topValue !== null) {
      // Recompute topOrd/SameReader
      const ord = this.termsIndex.lookupTerm(this.topValue);
      if (ord >= 0) {
        this.topSameReader = true;
        this.topOrd = ord;
      } else {
        this.topSameReader = false;
        this.topOrd = -ord - 2;
      }
    } else {
      this.topOrd = this.missingOrd;
      this.topSameReader = true;
    }

    if (this.bottomSlot !== -1) {
      // Recompute bottomOrd/SameReader
      this.setBottom(this.bottomSlot);
    }

    return this;
  }

  setBottom(bottom: number): void {
    this.bottomSlot = bottom;

    this.bottomValue = this.values[this.bottomSlot]!;
    if (this.currentReaderGen === this.readerGen[this.bottomSlot]) {
      this.bottomOrd = this.ords[this.bottomSlot]!;
      this.bottomSameReader = true;
    } else {
      if (this.bottomValue === null) {
        // missingOrd is null for all segments
        lassert(() => this.ords[this.bottomSlot] === this.missingOrd);
        this.bottomOrd = this.missingOrd;
        this.bottomSameReader = true;
        this.readerGen[this.bottomSlot] = this.currentReaderGen;
      } else {
        const ord = this.termsIndex.lookupTerm(this.bottomValue);
        if (ord < 0) {
          this.bottomOrd = -ord - 2;
          this.bottomSameReader = false;
        } else {
          this.bottomOrd = ord;
          // exact value match
          this.bottomSameReader = true;
          this.readerGen[this.bottomSlot] = this.currentReaderGen;
          this.ords[this.bottomSlot] = this.bottomOrd;
        }
      }
    }
  }

  setTopValue(value: BytesRef | null): void {
    // null is fine: it means the last doc of the prior search was missing this value
    this.topValue = value;
  }

  value(slot: number): BytesRef | null {
    return this.values[slot]!;
  }

  compareTop(doc: number): number {
    let ord = this.termsIndex.getOrd(doc);
    if (ord === -1) ord = this.missingOrd;

    if (this.topSameReader) {
      // ord is precisely comparable, even in the equal-case
      return this.topOrd - ord;
    } else if (ord <= this.topOrd) {
      // the equals case always means doc is < value (because we set lastOrd to the lower bound)
      return 1;
    }
    return -1;
  }

  override compareValues(val1: BytesRef | null, val2: BytesRef | null): number {
    if (val1 === null) {
      if (val2 === null) return 0;
      return this.missingSortCmp;
    } else if (val2 === null) {
      return -this.missingSortCmp;
    }
    return val1.compareTo(val2);
  }

  setScorer(_scorer: Scorer): void {}
}

/** Sorts by field's natural Term sort order. All comparisons are done using BytesRef.compareTo, which is slow for medium to large result sets but possibly very fast for very small results sets. */
export class TermValComparator extends FieldComparator<BytesRef | null> implements LeafFieldComparator {
  private readonly values: Array<BytesRef | null>;
  private readonly tempBRs: Array<BytesRefBuilder | null>;
  private docTerms!: BinaryDocValues;
  private docsWithField: Bits | null = null;
  private readonly field: string;
  private bottom: BytesRef | null = null;
  private topValue: BytesRef | null = null;
  private readonly missingSortCmp: number;

  /** Sole constructor. */
  constructor(numHits: number, field: string, sortMissingLast: boolean) {
    super();
    this.values = new Array<BytesRef | null>(numHits).fill(null);
    this.tempBRs = new Array<BytesRefBuilder | null>(numHits).fill(null);
    this.field = field;
    this.missingSortCmp = sortMissingLast ? 1 : -1;
  }

  compare(slot1: number, slot2: number): number {
    const val1 = this.values[slot1]!;
    const val2 = this.values[slot2]!;
    return this.compareValues(val1, val2);
  }

  compareBottom(doc: number): number {
    const comparableBytes = this.getComparableBytes(doc, this.docTerms.get(doc));
    return this.compareValues(this.bottom, comparableBytes);
  }

  copy(slot: number, doc: number): void {
    const comparableBytes = this.getComparableBytes(doc, this.docTerms.get(doc));
    if (comparableBytes === null) {
      this.values[slot] = null;
    } else {
      if (this.tempBRs[slot] === null) this.tempBRs[slot] = new BytesRefBuilder();
      this.tempBRs[slot]!.copyBytes(comparableBytes);
      this.values[slot] = this.tempBRs[slot]!.get();
    }
  }

  /** Retrieves the BinaryDocValues for the field in this segment */
  protected getBinaryDocValues(context: LeafReaderContext, field: string): BinaryDocValues {
    return DocValues.getBinary(context.reader(), field);
  }

  /** Retrieves the set of documents that have a value in this segment */
  protected getDocsWithField(context: LeafReaderContext, field: string): Bits {
    return DocValues.getDocsWithField(context.reader(), field);
  }

  /** Check whether the given value represents <tt>null</tt>. This can be useful if the {@link BinaryDocValues} returned by {@link #getBinaryDocValues} use a special value as a sentinel. The default implementation checks {@link #getDocsWithField}. */
  protected isNull(doc: number, _term: BytesRef): boolean {
    return this.docsWithField !== null && this.docsWithField.get(doc) === false;
  }

  getLeafComparator(context: LeafReaderContext): LeafFieldComparator {
    this.docTerms = this.getBinaryDocValues(context, this.field);
    this.docsWithField = this.getDocsWithField(context, this.field);
    if (this.docsWithField instanceof Bits.MatchAllBits) {
      this.docsWithField = null;
    }
    return this;
  }

  setBottom(slot: number): void {
    this.bottom = this.values[slot]!;
  }

  setTopValue(value: BytesRef | null): void {
    // null is fine: it means the last doc of the prior search was missing this value
    this.topValue = value;
  }

  value(slot: number): BytesRef | null {
    return this.values[slot]!;
  }

  override compareValues(val1: BytesRef | null, val2: BytesRef | null): number {
    // missing always sorts first:
    if (val1 === null) {
      if (val2 === null) return 0;
      return this.missingSortCmp;
    } else if (val2 === null) {
      return -this.missingSortCmp;
    }
    return val1.compareTo(val2);
  }

  compareTop(doc: number): number {
    const comparableBytes = this.getComparableBytes(doc, this.docTerms.get(doc));
    return this.compareValues(this.topValue, comparableBytes);
  }

  private getComparableBytes(doc: number, term: BytesRef): BytesRef | null {
    if (term.length === 0 && this.isNull(doc, term)) return null;
    return term;
  }

  setScorer(_scorer: Scorer): void {}
}

// Java nests these classes in FieldComparator (FieldComparator.IntComparator, ...): same names as static members.
Object.assign(FieldComparator, {
  NumericComparator,
  DoubleComparator,
  FloatComparator,
  IntComparator,
  LongComparator,
  RelevanceComparator,
  DocComparator,
  TermOrdValComparator,
  TermValComparator,
});
