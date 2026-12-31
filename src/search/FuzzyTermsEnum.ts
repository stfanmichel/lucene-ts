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
// Port of org.apache.lucene.search.FuzzyTermsEnum (Lucene 5.2.1). Java floats are rounded with Math.fround.

import { IllegalArgumentException, UnsupportedOperationException } from "../errors.js";
import { AcceptStatus, FilteredTermsEnum } from "../index/FilteredTermsEnum.js";
import type { PostingsEnum } from "../index/PostingsEnum.js";
import type { Term } from "../index/Term.js";
import type { TermState } from "../index/TermState.js";
import type { Terms } from "../index/Terms.js";
import { TermsEnum, TermsEnumSeekStatus } from "../index/TermsEnum.js";
import { lassert } from "../util/assertions.js";
import { AttributeImpl } from "../util/AttributeSource.js";
import type { AttributeSource } from "../util/AttributeSource.js";
import { Automaton } from "../util/automaton/Automaton.js";
import type { ByteRunAutomaton } from "../util/automaton/ByteRunAutomaton.js";
import { CompiledAutomaton } from "../util/automaton/CompiledAutomaton.js";
import { LevenshteinAutomata } from "../util/automaton/LevenshteinAutomata.js";
import type { Bits } from "../util/Bits.js";
import { BytesRef } from "../util/BytesRef.js";
import { BytesRefBuilder } from "../util/BytesRefBuilder.js";
import { UnicodeUtil } from "../util/UnicodeUtil.js";
import { BoostAttribute } from "./BoostAttribute.js";
import { MaxNonCompetitiveBoostAttribute } from "./MaxNonCompetitiveBoostAttribute.js";

/** Stores compiled Levenshtein automata in an {@link AttributeSource} so that they are shared between segments. */
export class LevenshteinAutomataAttribute extends AttributeImpl {
  private readonly automata_: CompiledAutomaton[] = [];

  automata(): CompiledAutomaton[] {
    return this.automata_;
  }

  clear(): void {
    this.automata_.length = 0;
  }

  copyTo(target: AttributeImpl): void {
    const targetAutomata = (target as LevenshteinAutomataAttribute).automata();
    targetAutomata.length = 0;
    targetAutomata.push(...this.automata_);
  }
}

/**
 * Subclass of TermsEnum for enumerating all terms that are similar to the specified filter term.
 * <p>Term enumerations are always ordered by {@link BytesRef#compareTo}. Each term in the enumeration is greater than all that precede it.
 */
export class FuzzyTermsEnum extends TermsEnum {
  static readonly LevenshteinAutomataAttribute = LevenshteinAutomataAttribute;

  private actualEnum!: TermsEnum;
  private actualBoostAtt!: BoostAttribute;

  private readonly boostAtt: BoostAttribute;
  private readonly maxBoostAtt: MaxNonCompetitiveBoostAttribute;
  private readonly dfaAtt: LevenshteinAutomataAttribute;

  private bottom: number;
  private bottomTerm: BytesRef | null;

  /** @internal */ readonly minSimilarity: number;
  /** @internal */ readonly scale_factor: number;
  /** @internal */ readonly termLength: number;
  /** @internal */ maxEdits: number;
  /** @internal */ readonly raw: boolean;
  /** @internal */ readonly terms: Terms;
  /** @internal */ readonly queryTerm: Term;
  /** @internal */ readonly termText: Int32Array;
  /** @internal */ readonly realPrefixLength: number;
  private readonly transpositions: boolean;

  /**
   * Constructor for enumeration of all terms from specified <code>reader</code> which share a prefix of length <code>prefixLength</code> with <code>term</code> and which have a fuzzy similarity &gt; <code>minSimilarity</code>.
   */
  constructor(terms: Terms, atts: AttributeSource, term: Term, minSimilarity: number, prefixLength: number, transpositions: boolean) {
    super();
    minSimilarity = Math.fround(minSimilarity);
    if (minSimilarity >= 1.0 && minSimilarity !== Math.trunc(minSimilarity)) throw new IllegalArgumentException("fractional edit distances are not allowed");
    if (minSimilarity < 0.0) throw new IllegalArgumentException("minimumSimilarity cannot be less than 0");
    if (prefixLength < 0) throw new IllegalArgumentException("prefixLength cannot be less than 0");
    this.boostAtt = this.attributes().addAttribute(BoostAttribute);
    this.terms = terms;
    this.queryTerm = term;

    // convert the string into a utf32 int[] representation for fast comparisons
    const utf16 = term.text();
    const cps: number[] = [];
    for (let i = 0; i < utf16.length; ) {
      const cp = utf16.codePointAt(i)!;
      cps.push(cp);
      i += cp >= 0x10000 ? 2 : 1;
    }
    this.termText = Int32Array.from(cps);
    this.termLength = this.termText.length;
    this.dfaAtt = atts.addAttribute(LevenshteinAutomataAttribute);

    // The prefix could be longer than the word. It's kind of silly though.  It means we must match the entire word.
    this.realPrefixLength = prefixLength > this.termLength ? this.termLength : prefixLength;
    // if minSimilarity >= 1, we treat it as number of edits
    if (minSimilarity >= 1.0) {
      this.minSimilarity = 0; // just driven by number of edits
      this.maxEdits = Math.trunc(minSimilarity);
      this.raw = true;
    } else {
      this.minSimilarity = minSimilarity;
      // calculate the maximum k edits for this similarity
      this.maxEdits = this.initialMaxDistance(this.minSimilarity, this.termLength);
      this.raw = false;
    }
    if (transpositions && this.maxEdits > LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE) {
      throw new UnsupportedOperationException("with transpositions enabled, distances > " + LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE + " are not supported ");
    }
    this.transpositions = transpositions;
    this.scale_factor = Math.fround(1.0 / Math.fround(1.0 - this.minSimilarity));

    this.maxBoostAtt = atts.addAttribute(MaxNonCompetitiveBoostAttribute);
    this.bottom = this.maxBoostAtt.getMaxNonCompetitiveBoost();
    this.bottomTerm = this.maxBoostAtt.getCompetitiveTerm();
    this.bottomChanged(null, true);
  }

  /** Return an automata-based enum for matching up to <code>editDistance</code>, or null if the edit distance is too large. */
  protected getAutomatonEnum(editDistance: number, lastTerm: BytesRef | null): TermsEnum | null {
    const runAutomata = this.initAutomata(editDistance);
    if (editDistance < runAutomata.length) {
      const compiled = runAutomata[editDistance]!;
      return new AutomatonFuzzyTermsEnum(
        this,
        this.terms.intersect(compiled, lastTerm === null ? null : compiled.floor(lastTerm, new BytesRefBuilder())),
        runAutomata.slice(0, editDistance + 1),
      );
    }
    return null;
  }

  /** initialize levenshtein DFAs up to maxDistance, if possible */
  private initAutomata(maxDistance: number): CompiledAutomaton[] {
    const runAutomata = this.dfaAtt.automata();
    if (runAutomata.length <= maxDistance && maxDistance <= LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE) {
      const builder = new LevenshteinAutomata(UnicodeUtil.newString(this.termText, this.realPrefixLength, this.termText.length - this.realPrefixLength), this.transpositions);

      const prefix = UnicodeUtil.newString(this.termText, 0, this.realPrefixLength);
      for (let i = runAutomata.length; i <= maxDistance; i++) {
        const a: Automaton = builder.toAutomaton(i, prefix)!;
        // constructs the automaton, which is already deterministic
        runAutomata.push(new CompiledAutomaton(a, true, false));
      }
    }
    return runAutomata;
  }

  /** swap in a new actual enum to proxy to */
  protected setEnum(actualEnum: TermsEnum): void {
    this.actualEnum = actualEnum;
    this.actualBoostAtt = actualEnum.attributes().addAttribute(BoostAttribute);
  }

  /** fired when the max non-competitive boost has changed. This is the hook to swap in a smarter actualEnum. */
  private bottomChanged(lastTerm: BytesRef | null, init: boolean): void {
    const oldMaxEdits = this.maxEdits;

    // true if the last term encountered is lexicographically equal or after the bottom term in the PQ
    const termAfter = this.bottomTerm === null || (lastTerm !== null && lastTerm.compareTo(this.bottomTerm) >= 0);

    // as long as the max non-competitive boost is >= the max boost for some edit distance, keep dropping the max edit distance.
    while (this.maxEdits > 0 && (termAfter ? this.bottom >= this.calculateMaxBoost(this.maxEdits) : this.bottom > this.calculateMaxBoost(this.maxEdits))) this.maxEdits--;

    if (oldMaxEdits !== this.maxEdits || init) {
      // the maximum n has changed
      this.maxEditDistanceChanged(lastTerm, this.maxEdits, init);
    }
  }

  /** @internal */
  protected maxEditDistanceChanged(lastTerm: BytesRef | null, maxEdits: number, _init: boolean): void {
    const newEnum = this.getAutomatonEnum(maxEdits, lastTerm);
    // instead of assert, we do a hard check in case someone uses our enum directly
    // assert newEnum != null;
    if (newEnum === null) {
      lassert(() => maxEdits > LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE);
      throw new IllegalArgumentException("maxEdits cannot be > LevenshteinAutomata.MAXIMUM_SUPPORTED_DISTANCE");
    }
    this.setEnum(newEnum);
  }

  // for some raw min similarity and input term length, the maximum # of edits
  private initialMaxDistance(minimumSimilarity: number, termLen: number): number {
    return Math.trunc((1.0 - minimumSimilarity) * termLen);
  }

  // for some number of edits, the maximum possible scaled boost
  private calculateMaxBoost(nEdits: number): number {
    const similarity = Math.fround(1.0 - Math.fround(Math.fround(nEdits) / Math.fround(this.termLength)));
    return Math.fround(Math.fround(similarity - this.minSimilarity) * this.scale_factor);
  }

  private queuedBottom: BytesRef | null = null;

  next(): BytesRef | null {
    if (this.queuedBottom !== null) {
      this.bottomChanged(this.queuedBottom, false);
      this.queuedBottom = null;
    }

    const term = this.actualEnum.next();
    this.boostAtt.setBoost(this.actualBoostAtt.getBoost());

    const bottom = this.maxBoostAtt.getMaxNonCompetitiveBoost();
    const bottomTerm = this.maxBoostAtt.getCompetitiveTerm();
    if (term !== null && (bottom !== this.bottom || bottomTerm !== this.bottomTerm)) {
      this.bottom = bottom;
      this.bottomTerm = bottomTerm;
      // clone the term before potentially doing something with it; this is a rare but wonderful occurrence anyway
      this.queuedBottom = BytesRef.deepCopyOf(term);
    }

    return term;
  }

  // proxy all other enum calls to the actual enum
  docFreq(): number {
    return this.actualEnum.docFreq();
  }

  totalTermFreq(): number {
    return this.actualEnum.totalTermFreq();
  }

  postings(liveDocs: Bits | null, reuse: PostingsEnum | null, flags?: number): PostingsEnum | null {
    return this.actualEnum.postings(liveDocs, reuse, flags);
  }

  protected override seekExactState(term: BytesRef, state: TermState): void {
    this.actualEnum.seekExact(term, state);
  }

  override termState(): TermState {
    return this.actualEnum.termState();
  }

  ord(): number {
    return this.actualEnum.ord();
  }

  protected override seekExactTerm(text: BytesRef): boolean {
    return this.actualEnum.seekExact(text);
  }

  seekCeil(text: BytesRef): TermsEnumSeekStatus {
    return this.actualEnum.seekCeil(text);
  }

  protected seekExactOrd(ord: number): void {
    this.actualEnum.seekExact(ord);
  }

  term(): BytesRef {
    return this.actualEnum.term();
  }

  /** Returns the minimum similarity. */
  getMinSimilarity(): number {
    return this.minSimilarity;
  }

  /** Returns the scale factor. */
  getScaleFactor(): number {
    return this.scale_factor;
  }
}

/** Implement fuzzy enumeration with Terms.intersect. This is the fastest method as opposed to LinearFuzzyTermsEnum: as enumeration is logarithmic to the number of terms (instead of linear) and comparison is linear to length of the term (rather than quadratic). */
class AutomatonFuzzyTermsEnum extends FilteredTermsEnum {
  private readonly matchers: ByteRunAutomaton[];
  private readonly termRef: BytesRef;
  private readonly boostAtt2: BoostAttribute;

  constructor(
    private readonly outer: FuzzyTermsEnum,
    tenum: TermsEnum,
    compiled: CompiledAutomaton[],
  ) {
    super(tenum, false);
    this.matchers = compiled.map((c) => c.runAutomaton!);
    this.termRef = new BytesRef(outer.queryTerm.text());
    this.boostAtt2 = this.attributes().addAttribute(BoostAttribute);
  }

  protected accept(term: BytesRef): AcceptStatus {
    // we are a baseEnum with a prefix, so we ignore the first few chars? (the automata include the prefix)
    let ed = this.matchers.length - 1;

    // we are wrapping either an intersect() TermsEnum or an AutomatonTermsENum, so we know the outer DFA always matches.
    // now compute exact edit distance
    while (ed > 0) {
      if (this.matches(term, ed - 1)) ed--;
      else break;
    }

    // scale to a boost and return (if similarity > minSimilarity)
    if (ed === 0) {
      // exact match
      this.boostAtt2.setBoost(1.0);
      return AcceptStatus.YES;
    }
    const codePointCount = UnicodeUtil.codePointCount(term);
    const similarity = Math.fround(1.0 - Math.fround(Math.fround(ed) / Math.fround(Math.min(codePointCount, this.outer.termLength))));
    if (similarity > this.outer.minSimilarity) {
      this.boostAtt2.setBoost(Math.fround(Math.fround(similarity - this.outer.minSimilarity) * this.outer.scale_factor));
      return AcceptStatus.YES;
    }
    return AcceptStatus.NO;
  }

  /** returns true if term is within k edits of the query term */
  private matches(term: BytesRef, k: number): boolean {
    return k === 0 ? term.equals(this.termRef) : this.matchers[k]!.run(term.bytes, term.offset, term.length);
  }
}
