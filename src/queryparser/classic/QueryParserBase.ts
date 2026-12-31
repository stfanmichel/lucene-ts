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

// Port of org.apache.lucene.queryparser.classic.QueryParserBase (Lucene 5.2.1).
// Deviations: the Java overloads (getFieldQuery with quoted:boolean / slop:int, getBooleanQuery with/without disableCoord, put together with
// the TermRangeQuery / FuzzyQuery factories) are single methods dispatching on the argument; java.util.Date is epoch milliseconds;
// Locale is fixed to en_US semantics: setLocale/getLocale carry a language tag string that is only stored, case folding uses the JS root locale
// and the range-query date parsing implements the en_US SHORT pattern (M/d/yy, lenient) of DateFormat.getDateInstance(SHORT, locale);
// the time zone is either the process default (null) or "UTC"/"GMT"; CommonQueryParserConfiguration (flexible parser) is not ported.

import type { Analyzer } from "../../analysis/Analyzer.js";
import { TermToBytesRefAttribute } from "../../analysis/tokenattributes/TermToBytesRefAttribute.js";
import { DateTools, type Resolution } from "../../document/DateTools.js";
import { IllegalArgumentException, RuntimeException } from "../../errors.js";
import { Term } from "../../index/Term.js";
import { BooleanClause, Occur } from "../../search/BooleanClause.js";
import { BooleanQuery, TooManyClauses } from "../../search/BooleanQuery.js";
import { FuzzyQuery } from "../../search/FuzzyQuery.js";
import { MatchAllDocsQuery } from "../../search/MatchAllDocsQuery.js";
import { MultiPhraseQuery } from "../../search/MultiPhraseQuery.js";
import { MultiTermQuery } from "../../search/MultiTermQuery.js";
import type { RewriteMethod } from "../../search/RewriteMethod.js";
import { PhraseQuery } from "../../search/PhraseQuery.js";
import { PrefixQuery } from "../../search/PrefixQuery.js";
import type { Query } from "../../search/Query.js";
import { RegexpQuery } from "../../search/RegexpQuery.js";
import { TermRangeQuery } from "../../search/TermRangeQuery.js";
import { WildcardQuery } from "../../search/WildcardQuery.js";
import { Operations } from "../../util/automaton/Operations.js";
import { RegExp as LuceneRegExp } from "../../util/automaton/RegExp.js";
import { BytesRef } from "../../util/BytesRef.js";
import { Character } from "../../util/Character.js";
import { QueryBuilder } from "../../util/QueryBuilder.js";
import type { CharStream } from "./CharStream.js";
import { FastCharStream } from "./FastCharStream.js";
import { ParseException } from "./ParseException.js";
import type { Token } from "./Token.js";
import { TokenMgrError } from "./TokenMgrError.js";
import { StringReader } from "../../io/StringReader.js";

/** The default operator for parsing queries. Use {@link QueryParserBase#setDefaultOperator} to change it. */
export enum Operator {
  OR,
  AND,
}

/** Java's Float.valueOf(String).floatValue(): trims, accepts an optional f/F/d/D suffix, NaN and Infinity; throws on anything else. */
function javaParseFloat(s: string): number {
  const t = s.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "");
  const m = /^([+-]?)(NaN|Infinity|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[fFdD]?$/.exec(t);
  if (m === null) throw new IllegalArgumentException("not a float: " + s);
  if (m[2] === "NaN") return NaN;
  const v = m[2] === "Infinity" ? Infinity : Number(m[2]);
  return Math.fround(m[1] === "-" ? -v : v);
}

/** (int) cast of a float, like Java (saturating, NaN -> 0) */
function toInt(f: number): number {
  if (Number.isNaN(f)) return 0;
  if (f >= 2147483647) return 2147483647;
  if (f <= -2147483648) return -2147483648;
  return Math.trunc(f);
}

/** DateFormat.getDateInstance(SHORT, en_US).setLenient(true).parse(text): the M/d/yy pattern; returns epoch ms or null when unparsable */
function parseShortDate(text: string | null, timeZone: string | null): number | null {
  if (text === null) return null;
  const m = /^\s*(\d+)\/(\d+)\/(\d+)/.exec(text);
  if (m === null) return null;
  const month = parseInt(m[1]!, 10);
  const day = parseInt(m[2]!, 10);
  let year = parseInt(m[3]!, 10);
  if (m[3]!.length <= 2) {
    // two-digit years are interpreted within 80 years before / 20 years after now
    const now = new Date();
    const start = now.getUTCFullYear() - 80;
    const century = Math.floor(start / 100) * 100;
    year += century;
    if (year < start) year += 100;
  }
  const d = new Date(0);
  if (timeZone === null) {
    d.setFullYear(year, month - 1, day);
    d.setHours(0, 0, 0, 0);
  } else {
    d.setUTCFullYear(year, month - 1, day);
    d.setUTCHours(0, 0, 0, 0);
  }
  return d.getTime();
}

/** This class is overridden by QueryParser in QueryParser.jj and acts to separate the majority of the Java code from the .jj grammar file. */
export abstract class QueryParserBase extends QueryBuilder {
  static readonly CONJ_NONE = 0;
  static readonly CONJ_AND = 1;
  static readonly CONJ_OR = 2;

  static readonly MOD_NONE = 0;
  static readonly MOD_NOT = 10;
  static readonly MOD_REQ = 11;

  /** Alternative form of QueryParser.Operator.AND */
  static readonly AND_OPERATOR = Operator.AND;
  /** Alternative form of QueryParser.Operator.OR */
  static readonly OR_OPERATOR = Operator.OR;

  /** The actual operator that parser uses to combine query terms */
  operator: Operator = Operator.OR;

  lowercaseExpandedTerms = true;
  multiTermRewriteMethod: RewriteMethod = MultiTermQuery.CONSTANT_SCORE_REWRITE;
  allowLeadingWildcard = false;

  protected field: string | null = null;
  phraseSlop = 0;
  fuzzyMinSim: number = FuzzyQuery.defaultMinSimilarity;
  fuzzyPrefixLength: number = FuzzyQuery.defaultPrefixLength;
  locale = "en-US";
  timeZone: string | null = null;

  // the default date resolution
  dateResolution: Resolution | null = null;
  // maps field names to date resolutions
  fieldToDateResolution: Map<string, Resolution> | null = null;

  // Whether or not to analyze range terms when constructing RangeQuerys (For example, analyzing terms into collation keys for locale-sensitive RangeQuery)
  analyzeRangeTerms = false;

  autoGeneratePhraseQueries = false;
  maxDeterminizedStates: number = Operations.DEFAULT_MAX_DETERMINIZED_STATES;

  protected constructor() {
    super(null as unknown as Analyzer);
  }

  /** Initializes a query parser. Called by the QueryParser constructor */
  init(f: string, a: Analyzer): void {
    this.setAnalyzer(a);
    this.field = f;
    this.setAutoGeneratePhraseQueries(false);
  }

  // the generated parser will create these in QueryParser
  abstract ReInit(stream: CharStream): void;
  abstract TopLevelQuery(field: string | null): Query | null;

  /** Parses a query string, returning a {@link org.apache.lucene.search.Query}. */
  parse(query: string): Query {
    this.ReInit(new FastCharStream(new StringReader(query)));
    try {
      // TopLevelQuery is a Query followed by the end-of-input (EOF)
      const res = this.TopLevelQuery(this.field);
      return res !== null ? res : this.newBooleanQuery(false);
    } catch (tme) {
      if (tme instanceof ParseException || tme instanceof TokenMgrError) {
        const e = new ParseException("Cannot parse '" + query + "': " + tme.message);
        e.initCause(tme);
        throw e;
      }
      if (tme instanceof TooManyClauses) {
        const e = new ParseException("Cannot parse '" + query + "': too many boolean clauses");
        e.initCause(tme);
        throw e;
      }
      throw tme;
    }
  }

  /** @return Returns the default field. */
  getField(): string | null {
    return this.field;
  }

  /** @see #setAutoGeneratePhraseQueries(boolean) */
  getAutoGeneratePhraseQueries(): boolean {
    return this.autoGeneratePhraseQueries;
  }

  /** Set to true if phrase queries will be automatically generated when the analyzer returns more than one term from whitespace delimited text. */
  setAutoGeneratePhraseQueries(value: boolean): void {
    this.autoGeneratePhraseQueries = value;
  }

  /** Get the minimal similarity for fuzzy queries. */
  getFuzzyMinSim(): number {
    return this.fuzzyMinSim;
  }

  /** Set the minimum similarity for fuzzy queries. Default is 2f. */
  setFuzzyMinSim(fuzzyMinSim: number): void {
    this.fuzzyMinSim = Math.fround(fuzzyMinSim);
  }

  /** Get the prefix length for fuzzy queries. */
  getFuzzyPrefixLength(): number {
    return this.fuzzyPrefixLength;
  }

  /** Set the prefix length for fuzzy queries. Default is 0. */
  setFuzzyPrefixLength(fuzzyPrefixLength: number): void {
    this.fuzzyPrefixLength = fuzzyPrefixLength;
  }

  /** Sets the default slop for phrases. If zero, then exact phrase matches are required. Default value is zero. */
  setPhraseSlop(phraseSlop: number): void {
    this.phraseSlop = phraseSlop;
  }

  /** Gets the default slop for phrases. */
  getPhraseSlop(): number {
    return this.phraseSlop;
  }

  /** Set to <code>true</code> to allow leading wildcard characters. */
  setAllowLeadingWildcard(allowLeadingWildcard: boolean): void {
    this.allowLeadingWildcard = allowLeadingWildcard;
  }

  /** @see #setAllowLeadingWildcard(boolean) */
  getAllowLeadingWildcard(): boolean {
    return this.allowLeadingWildcard;
  }

  /** Sets the boolean operator of the QueryParser. In default mode (OR_OPERATOR) terms without any modifiers are considered optional. */
  setDefaultOperator(op: Operator): void {
    this.operator = op;
  }

  /** Gets implicit operator setting, which will be either AND_OPERATOR or OR_OPERATOR. */
  getDefaultOperator(): Operator {
    return this.operator;
  }

  /** Whether terms of wildcard, prefix, fuzzy and range queries are to be automatically lower-cased or not. Default is <code>true</code>. */
  setLowercaseExpandedTerms(lowercaseExpandedTerms: boolean): void {
    this.lowercaseExpandedTerms = lowercaseExpandedTerms;
  }

  /** @see #setLowercaseExpandedTerms(boolean) */
  getLowercaseExpandedTerms(): boolean {
    return this.lowercaseExpandedTerms;
  }

  /** By default QueryParser uses {@link MultiTermQuery#CONSTANT_SCORE_REWRITE} when creating a PrefixQuery, WildcardQuery or RangeQuery. */
  setMultiTermRewriteMethod(method: RewriteMethod): void {
    this.multiTermRewriteMethod = method;
  }

  /** @see #setMultiTermRewriteMethod */
  getMultiTermRewriteMethod(): RewriteMethod {
    return this.multiTermRewriteMethod;
  }

  /** Set locale (language tag) used by date range parsing, lowercasing, and other locale-sensitive operations. */
  setLocale(locale: string): void {
    this.locale = locale;
  }

  /** Returns current locale, allowing access by subclasses. */
  getLocale(): string {
    return this.locale;
  }

  /** Set the time zone used by date range parsing: null (process default), "UTC" or "GMT". */
  setTimeZone(timeZone: string | null): void {
    this.timeZone = timeZone === "GMT" ? "UTC" : timeZone;
  }

  getTimeZone(): string | null {
    return this.timeZone;
  }

  /** Sets the default date resolution used by RangeQueries for fields for which no specific date resolutions has been set (or the resolution of a given field when a field name is given). */
  setDateResolution(a: Resolution | string | null, b?: Resolution): void {
    if (b === undefined) {
      this.dateResolution = a as Resolution | null;
      return;
    }
    this.setFieldDateResolution(a as string, b);
  }

  /** Sets the date resolution used by RangeQueries for a specific field. */
  setFieldDateResolution(fieldName: string, dateResolution: Resolution): void {
    if (fieldName === null || fieldName === undefined) throw new IllegalArgumentException("Field cannot be null.");
    if (this.fieldToDateResolution === null) this.fieldToDateResolution = new Map();
    this.fieldToDateResolution.set(fieldName, dateResolution);
  }

  /** Returns the date resolution that is used by RangeQueries for the given field. Returns null, if no default or field specific date resolution has been set for the given field. */
  getDateResolution(fieldName: string): Resolution | null {
    if (fieldName === null || fieldName === undefined) throw new IllegalArgumentException("Field cannot be null.");
    if (this.fieldToDateResolution === null) {
      // no field specific date resolutions set; return default date resolution instead
      return this.dateResolution;
    }
    let resolution = this.fieldToDateResolution.get(fieldName);
    if (resolution === undefined) {
      // no date resolutions set for the given field; return default date resolution instead
      resolution = this.dateResolution ?? undefined;
    }
    return resolution ?? null;
  }

  /** Set whether or not to analyze range terms when constructing {@link TermRangeQuery}s. */
  setAnalyzeRangeTerms(analyzeRangeTerms: boolean): void {
    this.analyzeRangeTerms = analyzeRangeTerms;
  }

  /** @return whether or not to analyze range terms when constructing {@link TermRangeQuery}s. */
  getAnalyzeRangeTerms(): boolean {
    return this.analyzeRangeTerms;
  }

  /** Set the maximum number of states that determinizing a regexp query can result in. */
  setMaxDeterminizedStates(maxDeterminizedStates: number): void {
    this.maxDeterminizedStates = maxDeterminizedStates;
  }

  /** @see #setMaxDeterminizedStates(int) */
  getMaxDeterminizedStates(): number {
    return this.maxDeterminizedStates;
  }

  protected addClause(clauses: BooleanClause[], conj: number, mods: number, q: Query | null): void {
    let required: boolean;
    let prohibited: boolean;

    // If this term is introduced by AND, make the preceding term required, unless it's already prohibited
    if (clauses.length > 0 && conj === QueryParserBase.CONJ_AND) {
      const c = clauses[clauses.length - 1]!;
      if (!c.isProhibited()) c.setOccur(Occur.MUST);
    }

    if (clauses.length > 0 && this.operator === Operator.AND && conj === QueryParserBase.CONJ_OR) {
      // If this term is introduced by OR, make the preceding term optional, unless it's prohibited (that means we leave -a OR b but +a OR b-->a OR b)
      const c = clauses[clauses.length - 1]!;
      if (!c.isProhibited()) c.setOccur(Occur.SHOULD);
    }

    // We might have been passed a null query; the term might have been filtered away by the analyzer.
    if (q === null) return;

    if (this.operator === Operator.OR) {
      // We set REQUIRED if we're introduced by AND or +; PROHIBITED if introduced by NOT or -; make sure not to set both.
      prohibited = mods === QueryParserBase.MOD_NOT;
      required = mods === QueryParserBase.MOD_REQ;
      if (conj === QueryParserBase.CONJ_AND && !prohibited) required = true;
    } else {
      // We set PROHIBITED if we're introduced by NOT or -; We set REQUIRED if not PROHIBITED and not introduced by OR
      prohibited = mods === QueryParserBase.MOD_NOT;
      required = !prohibited && conj !== QueryParserBase.CONJ_OR;
    }
    if (required && !prohibited) clauses.push(this.newBooleanClause(q, Occur.MUST));
    else if (!required && !prohibited) clauses.push(this.newBooleanClause(q, Occur.SHOULD));
    else if (!required && prohibited) clauses.push(this.newBooleanClause(q, Occur.MUST_NOT));
    else throw new RuntimeException("Clause cannot be both required and prohibited");
  }

  /** Called when parser parses an input term token that contains one or more wildcard characters (like *), but is not a prefix term token (one that has just a single * character at the end) — and also the phrase variant with slop (third argument a number). */
  protected getFieldQuery(field: string | null, queryText: string, quotedOrSlop: boolean | number): Query | null {
    if (typeof quotedOrSlop === "number") {
      const slop = quotedOrSlop;
      const query = this.getFieldQuery(field, queryText, true);
      if (query instanceof PhraseQuery) query.setSlop(slop);
      if (query instanceof MultiPhraseQuery) query.setSlop(slop);
      return query;
    }
    return this.newFieldQuery(this.getAnalyzer(), field, queryText, quotedOrSlop);
  }

  /** Base implementation delegates to {@link #getFieldQuery(String,String,boolean)}. This method may be overridden, for example, to return a SpanNearQuery instead of a PhraseQuery. */
  protected newFieldQuery(analyzer: Analyzer, field: string | null, queryText: string, quoted: boolean): Query | null {
    // Use the analyzer to get all the tokens, and then build a TermQuery, PhraseQuery, or nothing based on the term count
    const occur = this.operator === Operator.AND ? Occur.MUST : Occur.SHOULD;
    return this.createFieldQuery(analyzer, occur, field!, queryText, quoted || this.autoGeneratePhraseQueries, this.phraseSlop);
  }

  /** Factory method for generating a query (similar to {@link #getWildcardQuery}). Called when parser parses an input term token that has the fuzzy suffix (~) appended. */
  protected getRangeQuery(field: string, part1: string | null, part2: string | null, startInclusive: boolean, endInclusive: boolean): Query {
    if (this.lowercaseExpandedTerms) {
      part1 = part1 === null ? null : part1.toLowerCase();
      part2 = part2 === null ? null : part2.toLowerCase();
    }

    const resolution = this.getDateResolution(field);

    try {
      const d1 = parseShortDate(part1, this.timeZone);
      if (d1 !== null) part1 = DateTools.dateToString(d1, resolution!);
    } catch {
      // ignore
    }

    try {
      let d2 = parseShortDate(part2, this.timeZone);
      if (d2 !== null) {
        if (endInclusive) {
          // The user can only specify the date, not the time, so make sure the time is set to the latest possible time of that date to really include all documents:
          const cal = new Date(d2);
          if (this.timeZone === null) cal.setHours(23, 59, 59, 999);
          else cal.setUTCHours(23, 59, 59, 999);
          d2 = cal.getTime();
        }
        part2 = DateTools.dateToString(d2, resolution!);
      }
    } catch {
      // ignore
    }

    return this.newRangeQuery(field, part1, part2, startInclusive, endInclusive);
  }

  /** Builds a new BooleanClause instance */
  protected newBooleanClause(q: Query, occur: Occur): BooleanClause {
    return new BooleanClause(q, occur);
  }

  /** Builds a new PrefixQuery instance */
  protected newPrefixQuery(prefix: Term): Query {
    const query = new PrefixQuery(prefix);
    query.setRewriteMethod(this.multiTermRewriteMethod);
    return query;
  }

  /** Builds a new RegexpQuery instance */
  protected newRegexpQuery(regexp: Term): Query {
    const query = new RegexpQuery(regexp, LuceneRegExp.ALL, this.maxDeterminizedStates);
    query.setRewriteMethod(this.multiTermRewriteMethod);
    return query;
  }

  /** Builds a new FuzzyQuery instance */
  protected newFuzzyQuery(term: Term, minimumSimilarity: number, prefixLength: number): Query {
    // FuzzyQuery doesn't yet allow constant score rewrite
    const text = term.text();
    const numEdits = FuzzyQuery.floatToEdits(minimumSimilarity, Character.codePointCount(text, 0, text.length));
    return new FuzzyQuery(term, numEdits, prefixLength);
  }

  // TODO: Should this be protected instead?
  private analyzeMultitermTermDefault(field: string, part: string): BytesRef {
    return this.analyzeMultitermTerm(field, part, this.getAnalyzer());
  }

  protected analyzeMultitermTerm(field: string, part: string, analyzerIn: Analyzer | null = null): BytesRef {
    if (analyzerIn === null) analyzerIn = this.getAnalyzer();

    const source = analyzerIn.tokenStream(field, part);
    try {
      source.reset();

      const termAtt = source.getAttribute(TermToBytesRefAttribute)!;
      const bytes = termAtt.getBytesRef();

      if (!source.incrementToken()) throw new IllegalArgumentException("analyzer returned no terms for multiTerm term: " + part);
      termAtt.fillBytesRef();
      if (source.incrementToken()) throw new IllegalArgumentException("analyzer returned too many terms for multiTerm term: " + part);
      source.end();
      return BytesRef.deepCopyOf(bytes);
    } finally {
      source.close();
    }
  }

  /** Builds a new {@link TermRangeQuery} instance */
  protected newRangeQuery(field: string, part1: string | null, part2: string | null, startInclusive: boolean, endInclusive: boolean): Query {
    let start: BytesRef | null;
    let end: BytesRef | null;

    if (part1 === null) start = null;
    else start = this.analyzeRangeTerms ? this.analyzeMultitermTermDefault(field, part1) : new BytesRef(part1);

    if (part2 === null) end = null;
    else end = this.analyzeRangeTerms ? this.analyzeMultitermTermDefault(field, part2) : new BytesRef(part2);

    const query = new TermRangeQuery(field, start, end, startInclusive, endInclusive);
    query.setRewriteMethod(this.multiTermRewriteMethod);
    return query;
  }

  /** Builds a new MatchAllDocsQuery instance */
  protected newMatchAllDocsQuery(): Query {
    return new MatchAllDocsQuery();
  }

  /** Builds a new WildcardQuery instance */
  protected newWildcardQuery(t: Term): Query {
    const query = new WildcardQuery(t);
    query.setRewriteMethod(this.multiTermRewriteMethod);
    return query;
  }

  /** Factory method for generating query, given a set of clauses. By default creates a boolean query composed of clauses passed in. */
  protected getBooleanQuery(clauses: BooleanClause[], disableCoord = false): Query | null {
    if (clauses.length === 0) return null; // all clause words were filtered away by the analyzer.
    const query = this.newBooleanQuery(disableCoord);
    for (const clause of clauses) query.add(clause);
    return query;
  }

  /** Factory method for generating a query. Called when parser parses an input term token that contains one or more wildcard characters (? and *), but is not a prefix term token (one that has just a single * character at the end) */
  protected getWildcardQuery(field: string | null, termStr: string): Query {
    if ("*" === field) {
      if ("*" === termStr) return this.newMatchAllDocsQuery();
    }
    if (!this.allowLeadingWildcard && (termStr.startsWith("*") || termStr.startsWith("?"))) {
      throw new ParseException("'*' or '?' not allowed as first character in WildcardQuery");
    }
    if (this.lowercaseExpandedTerms) termStr = termStr.toLowerCase();
    const t = new Term(field!, termStr);
    return this.newWildcardQuery(t);
  }

  /** Factory method for generating a query. Called when parser parses an input term token that has the regular expression syntax (e.g. /[a-z]foo/). */
  protected getRegexpQuery(field: string | null, termStr: string): Query {
    if (this.lowercaseExpandedTerms) termStr = termStr.toLowerCase();
    const t = new Term(field!, termStr);
    return this.newRegexpQuery(t);
  }

  /** Factory method for generating a query (similar to {@link #getWildcardQuery}). Called when parser parses an input term token that has the prefix wildcard (e.g. foo*). */
  protected getPrefixQuery(field: string | null, termStr: string): Query {
    if (!this.allowLeadingWildcard && termStr.startsWith("*")) throw new ParseException("'*' not allowed as first character in PrefixQuery");
    if (this.lowercaseExpandedTerms) termStr = termStr.toLowerCase();
    const t = new Term(field!, termStr);
    return this.newPrefixQuery(t);
  }

  /** Factory method for generating a query (similar to {@link #getWildcardQuery}). Called when parser parses an input term token that has the fuzzy suffix (~) appended. */
  protected getFuzzyQuery(field: string | null, termStr: string, minSimilarity: number): Query {
    if (this.lowercaseExpandedTerms) termStr = termStr.toLowerCase();
    const t = new Term(field!, termStr);
    return this.newFuzzyQuery(t, minSimilarity, this.fuzzyPrefixLength);
  }

  // extracted from the .jj grammar
  /** @internal */
  handleBareTokenQuery(qfield: string | null, term: Token, fuzzySlop: Token | null, prefix: boolean, wildcard: boolean, fuzzy: boolean, regexp: boolean): Query | null {
    let q: Query | null;

    const termImage = this.discardEscapeChar(term.image!);
    if (wildcard) {
      q = this.getWildcardQuery(qfield, term.image!);
    } else if (prefix) {
      q = this.getPrefixQuery(qfield, this.discardEscapeChar(term.image!.substring(0, term.image!.length - 1)));
    } else if (regexp) {
      q = this.getRegexpQuery(qfield, term.image!.substring(1, term.image!.length - 1));
    } else if (fuzzy) {
      q = this.handleBareFuzzy(qfield, fuzzySlop!, termImage);
    } else {
      q = this.getFieldQuery(qfield, termImage, false);
    }
    return q;
  }

  /** @internal */
  handleBareFuzzy(qfield: string | null, fuzzySlop: Token, termImage: string): Query {
    let fms = this.fuzzyMinSim;
    try {
      fms = javaParseFloat(fuzzySlop.image!.substring(1));
    } catch {
      // ignored
    }
    if (fms < 0.0) {
      throw new ParseException("Minimum similarity for a FuzzyQuery has to be between 0.0f and 1.0f !");
    } else if (fms >= 1.0 && fms !== toInt(fms)) {
      throw new ParseException("Fractional edit distances are not allowed!");
    }
    return this.getFuzzyQuery(qfield, termImage, fms);
  }

  /** @internal */
  handleQuotedTerm(qfield: string | null, term: Token, fuzzySlop: Token | null): Query | null {
    let s = this.phraseSlop; // default
    if (fuzzySlop !== null) {
      try {
        s = toInt(javaParseFloat(fuzzySlop.image!.substring(1)));
      } catch {
        // ignored
      }
    }
    return this.getFieldQuery(qfield, this.discardEscapeChar(term.image!.substring(1, term.image!.length - 1)), s);
  }

  /** @internal */
  handleBoost(q: Query | null, boost: Token | null): Query | null {
    if (boost !== null) {
      let f = 1.0;
      try {
        f = javaParseFloat(boost.image!);
      } catch {
        // Math.fround leaves f as 1.0 if the image is unparsable: avoid an Exception
      }
      // avoid boosting null queries, such as those caused by stop words
      if (q !== null) q.setBoost(f);
    }
    return q;
  }

  /** Returns a String where the escape char has been removed, or kept only once if there was a double escape. Supports escaped unicode characters, e. g. translates <code>\\u0041</code> to <code>A</code>. */
  discardEscapeChar(input: string): string {
    // Create char array to hold unescaped char sequence
    const output: number[] = [];

    // The length of the output can be less than the input due to discarded escape chars. This variable holds the actual length of the output
    let length = 0;

    // We remember whether the last processed character was an escape character
    let lastCharWasEscapeChar = false;

    // The multiplier the current unicode digit must be multiplied with. E. g. the first digit must be multiplied with 16^3, the second with 16^2...
    let codePointMultiplier = 0;

    // Used to calculate the codepoint of the escaped unicode character
    let codePoint = 0;

    for (let i = 0; i < input.length; i++) {
      const curChar = input.charCodeAt(i);
      if (codePointMultiplier > 0) {
        codePoint += QueryParserBase.hexToInt(curChar) * codePointMultiplier;
        codePointMultiplier >>>= 4;
        if (codePointMultiplier === 0) {
          output[length++] = codePoint & 0xffff;
          codePoint = 0;
        }
      } else if (lastCharWasEscapeChar) {
        if (curChar === 117 /* 'u' */) {
          // found an escaped unicode character
          codePointMultiplier = 16 * 16 * 16;
        } else {
          // this character was escaped
          output[length] = curChar;
          length++;
        }
        lastCharWasEscapeChar = false;
      } else {
        if (curChar === 92 /* '\\' */) {
          lastCharWasEscapeChar = true;
        } else {
          output[length] = curChar;
          length++;
        }
      }
    }

    if (codePointMultiplier > 0) throw new ParseException("Truncated unicode escape sequence.");
    if (lastCharWasEscapeChar) throw new ParseException("Term can not end with escape character.");

    let s = "";
    for (let i = 0; i < length; i += 8192) s += String.fromCharCode(...output.slice(i, Math.min(length, i + 8192)));
    return s;
  }

  /** Returns the numeric value of the hexadecimal character */
  static hexToInt(c: number): number {
    if (48 <= c && c <= 57) return c - 48;
    else if (97 <= c && c <= 102) return c - 97 + 10;
    else if (65 <= c && c <= 70) return c - 65 + 10;
    else throw new ParseException("Non-hex character in Unicode escape sequence: " + String.fromCharCode(c));
  }

  /** Returns a String where those characters that QueryParser expects to be escaped are escaped by a preceding <code>\</code>. */
  static escape(s: string): string {
    let sb = "";
    for (let i = 0; i < s.length; i++) {
      const c = s.charAt(i);
      // These characters are part of the query syntax and must be escaped
      if (c === "\\" || c === "+" || c === "-" || c === "!" || c === "(" || c === ")" || c === ":" || c === "^" || c === "[" || c === "]" || c === '"' || c === "{" || c === "}" || c === "~" || c === "*" || c === "?" || c === "|" || c === "&" || c === "/") {
        sb += "\\";
      }
      sb += c;
    }
    return sb;
  }
}
