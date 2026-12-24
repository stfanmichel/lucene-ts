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

// Port of org.apache.lucene.search.MultiPhraseQuery (Lucene 5.2.1). Java floats are rounded with Math.fround.
// Deviation: the Java inner classes MultiPhraseWeight / UnionPostingsEnum (+ DocsQueue, PositionsQueue) are module-private classes;
// HashMap<Term,TermContext> is a Map keyed by field + NUL + term bytes.

import { IllegalArgumentException, IllegalStateException, NullPointerException } from "../errors.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { PostingsEnum } from "../index/PostingsEnum.js";
import type { Term } from "../index/Term.js";
import { TermContext } from "../index/TermContext.js";
import { ArrayUtil } from "../util/ArrayUtil.js";
import type { Bits } from "../util/Bits.js";
import type { BytesRef } from "../util/BytesRef.js";
import { floatToString } from "../util/JavaNumbers.js";
import { PriorityQueue } from "../util/PriorityQueue.js";
import { ToStringUtils } from "../util/ToStringUtils.js";
import { Occur } from "./BooleanClause.js";
import { BooleanQuery } from "./BooleanQuery.js";
import { ExactPhraseScorer } from "./ExactPhraseScorer.js";
import { Explanation } from "./Explanation.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import { PostingsAndFreq } from "./PhraseQuery.js";
import { Query } from "./Query.js";
import type { Scorer } from "./Scorer.js";
import type { SimWeight, Similarity } from "./similarities/Similarity.js";
import { SloppyPhraseScorer } from "./SloppyPhraseScorer.js";
import { TermQuery } from "./TermQuery.js";
import type { TermStatistics } from "./TermStatistics.js";
import { Weight } from "./Weight.js";

function termKey(t: Term): string {
  const b = t.bytes();
  let s = t.field() + "\u0000";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b.bytes[b.offset + i]! & 0xff);
  return s;
}

/** Java Arrays.hashCode(Object[]) */
function termArrayHashCode(a: readonly Term[]): number {
  let result = 1;
  for (const t of a) result = (Math.imul(31, result) + t.hashCode()) | 0;
  return result;
}

/**
 * A generalized version of {@link PhraseQuery}, with the possibility of adding more than one term at the same position
 * that are treated as a disjunction (OR). To use this class to search for the phrase "Microsoft app*" first create a
 * MultiPhraseQuery and use {@link #add(Term)} to add the term "Microsoft", then find all terms that have "app" as prefix
 * using IndexReader.terms(Term), and use MultiPhraseQuery.add(Term[] terms) to add them to the query.
 */
export class MultiPhraseQuery extends Query {
  private field: string | null = null;
  private termArrays: Term[][] = [];
  private positions: number[] = [];

  private slop = 0;

  /** Sets the phrase slop for this query. */
  setSlop(s: number): void {
    if (s < 0) {
      throw new IllegalArgumentException("slop value cannot be negative");
    }
    this.slop = s | 0;
  }

  /** Gets the phrase slop for this query. */
  getSlop(): number {
    return this.slop;
  }

  /** Add a single term at the next position in the phrase. */
  add(term: Term): void;
  /** Add multiple terms at the next position in the phrase. Any of the terms may match (a disjunction). */
  add(terms: Term[]): void;
  /** Allows to specify the relative position of terms within the phrase. */
  add(terms: Term[], position: number): void;
  add(arg: Term | Term[], position?: number): void {
    if (!Array.isArray(arg)) {
      this.add([arg]);
      return;
    }
    const terms = arg;
    if (position === undefined) {
      position = 0;
      if (this.positions.length > 0) position = this.positions[this.positions.length - 1]! + 1;
    }
    if (terms === null || terms === undefined) throw new NullPointerException("Term array must not be null");
    if (this.termArrays.length === 0) this.field = terms[0]!.field();

    for (let i = 0; i < terms.length; i++) {
      if (terms[i]!.field() !== this.field) {
        throw new IllegalArgumentException("All phrase terms must be in the same field (" + this.field + "): " + terms[i]);
      }
    }

    this.termArrays.push(terms);
    this.positions.push(position);
  }

  /** Returns a List of the terms in the multiphrase. Do not modify the List or its contents. */
  getTermArrays(): readonly Term[][] {
    return this.termArrays;
  }

  /** Returns the relative positions of terms in this phrase. */
  getPositions(): number[] {
    return [...this.positions];
  }

  /** @internal accessors for the weight (private fields in Java's enclosing class) */
  _field(): string {
    return this.field!;
  }

  override rewrite(reader: IndexReader): Query {
    void reader;
    if (this.termArrays.length === 0) {
      const bq = new BooleanQuery();
      bq.setBoost(this.getBoost());
      return bq;
    } else if (this.termArrays.length === 1) {
      // optimize one-term case
      const terms = this.termArrays[0]!;
      const boq = new BooleanQuery(true);
      for (let i = 0; i < terms.length; i++) {
        boq.add(new TermQuery(terms[i]!), Occur.SHOULD);
      }
      boq.setBoost(this.getBoost());
      return boq;
    } else {
      return this;
    }
  }

  override createWeight(searcher: IndexSearcher, needsScores: boolean): Weight {
    return new MultiPhraseWeight(this, searcher, needsScores);
  }

  /** Prints a user-readable version of this query. */
  toStringField(f: string): string {
    let buffer = "";
    if (this.field === null || this.field !== f) {
      buffer += this.field;
      buffer += ":";
    }

    buffer += '"';
    let k = 0;
    let lastPos = -1;
    let first = true;
    for (const terms of this.termArrays) {
      const position = this.positions[k]!;
      if (first) {
        first = false;
      } else {
        buffer += " ";
        for (let j = 1; j < position - lastPos; j++) {
          buffer += "? ";
        }
      }
      if (terms.length > 1) {
        buffer += "(";
        for (let j = 0; j < terms.length; j++) {
          buffer += terms[j]!.text();
          if (j < terms.length - 1) buffer += " ";
        }
        buffer += ")";
      } else {
        buffer += terms[0]!.text();
      }
      lastPos = position;
      ++k;
    }
    buffer += '"';

    if (this.slop !== 0) {
      buffer += "~";
      buffer += this.slop;
    }

    buffer += ToStringUtils.boost(this.getBoost());

    return buffer;
  }

  /** Returns true if <code>o</code> is equal to this. */
  override equals(o: unknown): boolean {
    if (!(o instanceof MultiPhraseQuery)) return false;
    return (
      super.equals(o) &&
      this.slop === o.slop &&
      this.termArraysEquals(this.termArrays, o.termArrays) &&
      this.positions.length === o.positions.length &&
      this.positions.every((p, i) => p === o.positions[i])
    );
  }

  /** Returns a hash code value for this object. */
  override hashCode(): number {
    let ph = 1;
    for (const p of this.positions) ph = (Math.imul(31, ph) + p) | 0;
    return super.hashCode() ^ this.slop ^ this.termArraysHashCode() ^ ph;
  }

  // Breakout calculation of the termArrays hashcode
  private termArraysHashCode(): number {
    let hashCode = 1;
    for (const termArray of this.termArrays) {
      hashCode = (Math.imul(31, hashCode) + (termArray === null ? 0 : termArrayHashCode(termArray))) | 0;
    }
    return hashCode;
  }

  // Breakout calculation of the termArrays equals
  private termArraysEquals(termArrays1: readonly Term[][], termArrays2: readonly Term[][]): boolean {
    if (termArrays1.length !== termArrays2.length) {
      return false;
    }
    for (let i = 0; i < termArrays1.length; i++) {
      const a1 = termArrays1[i]!;
      const a2 = termArrays2[i]!;
      if (a1.length !== a2.length) return false;
      for (let j = 0; j < a1.length; j++) if (!a1[j]!.equals(a2[j]!)) return false;
    }
    return true;
  }
}

class MultiPhraseWeight extends Weight {
  private readonly q: MultiPhraseQuery;
  private readonly similarity: Similarity;
  private readonly stats: SimWeight;
  private readonly termContexts = new Map<string, TermContext>();
  private readonly needsScores: boolean;

  constructor(q: MultiPhraseQuery, searcher: IndexSearcher, needsScores: boolean) {
    super(q);
    this.q = q;
    this.needsScores = needsScores;
    this.similarity = searcher.getSimilarity(needsScores);
    const context = searcher.getTopReaderContext();

    // compute idf
    const allTermStats: TermStatistics[] = [];
    for (const terms of q.getTermArrays()) {
      for (const term of terms) {
        const key = termKey(term);
        let termContext = this.termContexts.get(key);
        if (termContext === undefined) {
          termContext = TermContext.build(context, term);
          this.termContexts.set(key, termContext);
        }
        allTermStats.push(searcher.termStatistics(term, termContext));
      }
    }
    this.stats = this.similarity.computeWeight(q.getBoost(), searcher.collectionStatistics(q._field()), ...allTermStats);
  }

  extractTerms(terms: Set<Term>): void {
    for (const arr of this.q.getTermArrays()) {
      for (const term of arr) {
        terms.add(term);
      }
    }
  }

  getValueForNormalization(): number {
    return this.stats.getValueForNormalization();
  }

  normalize(queryNorm: number, topLevelBoost: number): void {
    this.stats.normalize(queryNorm, topLevelBoost);
  }

  scorer(context: LeafReaderContext, acceptDocs: Bits | null): Scorer | null {
    const termArrays = this.q.getTermArrays();
    const positions = this.q.getPositions();
    const slop = this.q.getSlop();
    const field = this.q._field();
    if (termArrays.length === 0) throw new Error("assertion failed: !termArrays.isEmpty()");
    const reader = context.reader();
    const liveDocs = acceptDocs;

    const postingsFreqs: PostingsAndFreq[] = new Array<PostingsAndFreq>(termArrays.length);

    const fieldTerms = reader.terms(field);
    if (fieldTerms === null) {
      return null;
    }

    // Reuse single TermsEnum below:
    if (fieldTerms.hasPositions() === false) {
      throw new IllegalStateException('field "' + field + '" was indexed without position data; cannot run MultiPhraseQuery (phrase=' + this.getQuery() + ")");
    }

    const termsEnum = fieldTerms.iterator();

    for (let pos = 0; pos < postingsFreqs.length; pos++) {
      const terms = termArrays[pos]!;

      const postings: PostingsEnum[] = [];
      for (const term of terms) {
        const termState = this.termContexts.get(termKey(term))!.get(context.ord);
        if (termState !== null) {
          termsEnum.seekExact(term.bytes(), termState);
          postings.push(termsEnum.postings(liveDocs, null, PostingsEnum.POSITIONS)!);
        }
      }

      if (postings.length === 0) {
        return null;
      }

      const postingsEnum: PostingsEnum = postings.length === 1 ? postings[0]! : new UnionPostingsEnum(postings);

      postingsFreqs[pos] = new PostingsAndFreq(postingsEnum, positions[pos]!, ...terms);
    }

    // sort by increasing docFreq order
    if (slop === 0) {
      ArrayUtil.timSort(postingsFreqs);
    }

    if (slop === 0) {
      return new ExactPhraseScorer(this, postingsFreqs, this.similarity.simScorer(this.stats, context), this.needsScores);
    } else {
      return new SloppyPhraseScorer(this, postingsFreqs, slop, this.similarity.simScorer(this.stats, context), this.needsScores);
    }
  }

  explain(context: LeafReaderContext, doc: number): Explanation {
    const scorer = this.scorer(context, context.reader().getLiveDocs());
    if (scorer !== null) {
      const newDoc = scorer.advance(doc);
      if (newDoc === doc) {
        const freq = this.q.getSlop() === 0 ? scorer.freq() : (scorer as SloppyPhraseScorer).sloppyFreq();
        const docScorer = this.similarity.simScorer(this.stats, context);
        const freqExplanation = Explanation.match(freq, "phraseFreq=" + floatToString(freq));
        const scoreExplanation = docScorer.explain(doc, freqExplanation);
        return Explanation.match(
          scoreExplanation.getValue(),
          "weight(" + this.getQuery() + " in " + doc + ") [" + this.similarity.constructor.name + "], result of:",
          scoreExplanation,
        );
      }
    }

    return Explanation.noMatch("no matching term");
  }
}

/**
 * Takes the logical union of multiple PostingsEnum iterators.
 * @internal
 */
export class UnionPostingsEnum extends PostingsEnum {
  private readonly docsQueue: DocsQueue;
  private readonly _cost: number;
  private readonly posQueue = new PositionsQueue();
  private posQueueDoc = -2;
  private readonly subs: PostingsEnum[];

  constructor(subs: readonly PostingsEnum[]) {
    super();
    this.docsQueue = new DocsQueue(subs.length);
    let cost = 0;
    for (const sub of subs) {
      this.docsQueue.add(sub);
      cost += sub.cost();
    }
    this._cost = cost;
    this.subs = [...subs];
  }

  freq(): number {
    const doc = this.docID();
    if (doc !== this.posQueueDoc) {
      this.posQueue.clear();
      for (const sub of this.subs) {
        if (sub.docID() === doc) {
          const freq = sub.freq();
          for (let i = 0; i < freq; i++) {
            this.posQueue.add(sub.nextPosition());
          }
        }
      }
      this.posQueue.sort();
      this.posQueueDoc = doc;
    }
    return this.posQueue.size();
  }

  nextPosition(): number {
    return this.posQueue.next();
  }

  docID(): number {
    return this.docsQueue.top()!.docID();
  }

  nextDoc(): number {
    let top = this.docsQueue.top()!;
    const doc = top.docID();

    do {
      top.nextDoc();
      top = this.docsQueue.updateTop()!;
    } while (top.docID() === doc);

    return top.docID();
  }

  advance(target: number): number {
    let top = this.docsQueue.top()!;

    do {
      top.advance(target);
      top = this.docsQueue.updateTop()!;
    } while (top.docID() < target);

    return top.docID();
  }

  cost(): number {
    return this._cost;
  }

  startOffset(): number {
    return -1; // offsets are unsupported
  }

  endOffset(): number {
    return -1; // offsets are unsupported
  }

  getPayload(): BytesRef | null {
    return null; // payloads are unsupported
  }
}

class DocsQueue extends PriorityQueue<PostingsEnum> {
  constructor(size: number) {
    super(size);
  }

  protected lessThan(a: PostingsEnum, b: PostingsEnum): boolean {
    return a.docID() < b.docID();
  }
}

/** Slightly modified version of the PositionsQueue used by the Java implementation (a growable int[] with a read index). */
class PositionsQueue {
  private arraySize = 16;
  private index = 0;
  private _size = 0;
  private array = new Int32Array(this.arraySize);

  add(i: number): void {
    if (this._size === this.arraySize) this.growArray();
    this.array[this._size++] = i;
  }

  next(): number {
    return this.array[this.index++]!;
  }

  sort(): void {
    this.array.subarray(this.index, this._size).sort();
  }

  clear(): void {
    this.index = 0;
    this._size = 0;
  }

  size(): number {
    return this._size;
  }

  private growArray(): void {
    const newArray = new Int32Array(this.arraySize * 2);
    newArray.set(this.array, 0);
    this.array = newArray;
    this.arraySize *= 2;
  }
}
