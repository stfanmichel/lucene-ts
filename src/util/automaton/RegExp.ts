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
// Port of org.apache.lucene.util.automaton.RegExp (Lucene 5.2.1).

import { IllegalArgumentException, NumberFormatException } from "../../errors.js";
import type { Automaton } from "./Automaton.js";
import type { AutomatonProvider } from "./AutomatonProvider.js";
import { Automata } from "./Automata.js";
import { MinimizationOperations } from "./MinimizationOperations.js";
import { Operations } from "./Operations.js";
import { TooComplexToDeterminizeException } from "./TooComplexToDeterminizeException.js";

/** @internal Kind of node in the regexp tree. */
export enum Kind {
  REGEXP_UNION,
  REGEXP_CONCATENATION,
  REGEXP_INTERSECTION,
  REGEXP_OPTIONAL,
  REGEXP_REPEAT,
  REGEXP_REPEAT_MIN,
  REGEXP_REPEAT_MINMAX,
  REGEXP_COMPLEMENT,
  REGEXP_CHAR,
  REGEXP_CHAR_RANGE,
  REGEXP_ANYCHAR,
  REGEXP_EMPTY,
  REGEXP_STRING,
  REGEXP_ANYSTRING,
  REGEXP_AUTOMATON,
  REGEXP_INTERVAL,
}

function charCount(c: number): number {
  return c >= 0x10000 ? 2 : 1;
}

/** Integer.parseInt for radix 10. */
function parseInt10(s: string): number {
  if (!/^[+-]?[0-9]+$/.test(s)) throw new NumberFormatException('For input string: "' + s + '"');
  const v = Number(s);
  if (v > 2147483647 || v < -2147483648) throw new NumberFormatException('For input string: "' + s + '"');
  return v;
}

function appendCp(b: string[], cp: number): void {
  b.push(String.fromCodePoint(cp));
}

/**
 * Regular Expression extension to Automaton. Regular expressions are built from the following abstract syntax: (see Java docs for details).
 */
export class RegExp {
  static readonly Kind = Kind;

  /** Syntax flag, enables intersection (&). */
  static readonly INTERSECTION = 0x0001;
  /** Syntax flag, enables complement (~). */
  static readonly COMPLEMENT = 0x0002;
  /** Syntax flag, enables empty language (#). */
  static readonly EMPTY = 0x0004;
  /** Syntax flag, enables anystring (@). */
  static readonly ANYSTRING = 0x0008;
  /** Syntax flag, enables named automata (&lt;identifier&gt;). */
  static readonly AUTOMATON = 0x0010;
  /** Syntax flag, enables numerical intervals (&lt;n-m&gt;). */
  static readonly INTERVAL = 0x0020;
  /** Syntax flag, enables all optional regexp syntax. */
  static readonly ALL = 0xffff;
  /** Syntax flag, enables no optional regexp syntax. */
  static readonly NONE = 0x0000;

  private readonly originalString: string | null;

  /** @internal */ kind!: Kind;
  /** @internal */ exp1!: RegExp;
  /** @internal */ exp2!: RegExp;
  /** @internal */ s!: string;
  /** @internal */ c = 0;
  /** @internal */ min = 0;
  /** @internal */ max = 0;
  /** @internal */ digits = 0;
  /** @internal */ from = 0;
  /** @internal */ to = 0;

  private flags = 0;
  private pos = 0;

  /**
   * Constructs new RegExp from a string. Same as RegExp(s, ALL) when called with one argument. When called without argument, builds an
   * empty node (internal use).
   */
  constructor(s?: string, syntaxFlags: number = RegExp.ALL) {
    if (s === undefined) {
      this.originalString = null;
      return;
    }
    this.originalString = s;
    this.flags = syntaxFlags;
    let e: RegExp;
    if (s.length === 0) e = RegExp.makeString(s);
    else {
      e = this.parseUnionExp();
      if (this.pos < s.length) throw new IllegalArgumentException("end-of-string expected at position " + this.pos);
    }
    this.kind = e.kind;
    this.exp1 = e.exp1;
    this.exp2 = e.exp2;
    this.s = e.s;
    this.c = e.c;
    this.min = e.min;
    this.max = e.max;
    this.digits = e.digits;
    this.from = e.from;
    this.to = e.to;
  }

  /**
   * Constructs new Automaton from this RegExp. Same as toAutomaton(null, null, maxDeterminizedStates) (default
   * Operations.DEFAULT_MAX_DETERMINIZED_STATES). Also accepts a provider or a map of automata.
   */
  toAutomaton(
    arg1?: number | AutomatonProvider | Map<string, Automaton> | null,
    arg2?: number,
  ): Automaton {
    let automata: Map<string, Automaton> | null = null;
    let provider: AutomatonProvider | null = null;
    let max = Operations.DEFAULT_MAX_DETERMINIZED_STATES;
    if (typeof arg1 === "number") max = arg1;
    else {
      if (arg1 instanceof Map) automata = arg1;
      else if (arg1 != null) provider = arg1;
      if (arg2 !== undefined) max = arg2;
    }
    try {
      return this.toAutomatonInternal(automata, provider, max);
    } catch (e) {
      if (e instanceof TooComplexToDeterminizeException) throw new TooComplexToDeterminizeException(this, e);
      throw e;
    }
  }

  private toAutomatonInternal(
    automata: Map<string, Automaton> | null,
    provider: AutomatonProvider | null,
    maxDeterminizedStates: number,
  ): Automaton {
    let list: Automaton[];
    let a: Automaton | null = null;
    switch (this.kind) {
      case Kind.REGEXP_UNION:
        list = [];
        this.findLeaves(this.exp1, Kind.REGEXP_UNION, list, automata, provider, maxDeterminizedStates);
        this.findLeaves(this.exp2, Kind.REGEXP_UNION, list, automata, provider, maxDeterminizedStates);
        a = Operations.union(list);
        a = MinimizationOperations.minimize(a, maxDeterminizedStates);
        break;
      case Kind.REGEXP_CONCATENATION:
        list = [];
        this.findLeaves(this.exp1, Kind.REGEXP_CONCATENATION, list, automata, provider, maxDeterminizedStates);
        this.findLeaves(this.exp2, Kind.REGEXP_CONCATENATION, list, automata, provider, maxDeterminizedStates);
        a = Operations.concatenate(list);
        a = MinimizationOperations.minimize(a, maxDeterminizedStates);
        break;
      case Kind.REGEXP_INTERSECTION:
        a = Operations.intersection(
          this.exp1.toAutomatonInternal(automata, provider, maxDeterminizedStates),
          this.exp2.toAutomatonInternal(automata, provider, maxDeterminizedStates),
        );
        a = MinimizationOperations.minimize(a, maxDeterminizedStates);
        break;
      case Kind.REGEXP_OPTIONAL:
        a = Operations.optional(this.exp1.toAutomatonInternal(automata, provider, maxDeterminizedStates));
        a = MinimizationOperations.minimize(a, maxDeterminizedStates);
        break;
      case Kind.REGEXP_REPEAT:
        a = Operations.repeat(this.exp1.toAutomatonInternal(automata, provider, maxDeterminizedStates));
        a = MinimizationOperations.minimize(a, maxDeterminizedStates);
        break;
      case Kind.REGEXP_REPEAT_MIN:
        a = Operations.repeat(this.exp1.toAutomatonInternal(automata, provider, maxDeterminizedStates), this.min);
        a = MinimizationOperations.minimize(a, maxDeterminizedStates);
        break;
      case Kind.REGEXP_REPEAT_MINMAX:
        a = Operations.repeat(this.exp1.toAutomatonInternal(automata, provider, maxDeterminizedStates), this.min, this.max);
        a = MinimizationOperations.minimize(a, maxDeterminizedStates);
        break;
      case Kind.REGEXP_COMPLEMENT:
        a = Operations.complement(this.exp1.toAutomatonInternal(automata, provider, maxDeterminizedStates), maxDeterminizedStates);
        a = MinimizationOperations.minimize(a, maxDeterminizedStates);
        break;
      case Kind.REGEXP_CHAR:
        a = Automata.makeChar(this.c);
        break;
      case Kind.REGEXP_CHAR_RANGE:
        a = Automata.makeCharRange(this.from, this.to);
        break;
      case Kind.REGEXP_ANYCHAR:
        a = Automata.makeAnyChar();
        break;
      case Kind.REGEXP_EMPTY:
        a = Automata.makeEmpty();
        break;
      case Kind.REGEXP_STRING:
        a = Automata.makeString(this.s);
        break;
      case Kind.REGEXP_ANYSTRING:
        a = Automata.makeAnyString();
        break;
      case Kind.REGEXP_AUTOMATON: {
        let aa: Automaton | null | undefined = null;
        if (automata != null) aa = automata.get(this.s);
        if (aa == null && provider != null) aa = provider.getAutomaton(this.s);
        if (aa == null) throw new IllegalArgumentException("'" + this.s + "' not found");
        a = aa;
        break;
      }
      case Kind.REGEXP_INTERVAL:
        a = Automata.makeDecimalInterval(this.min, this.max, this.digits);
        break;
    }
    return a as Automaton;
  }

  private findLeaves(
    exp: RegExp,
    kind: Kind,
    list: Automaton[],
    automata: Map<string, Automaton> | null,
    provider: AutomatonProvider | null,
    maxDeterminizedStates: number,
  ): void {
    if (exp.kind === kind) {
      this.findLeaves(exp.exp1, kind, list, automata, provider, maxDeterminizedStates);
      this.findLeaves(exp.exp2, kind, list, automata, provider, maxDeterminizedStates);
    } else {
      list.push(exp.toAutomatonInternal(automata, provider, maxDeterminizedStates));
    }
  }

  /** The string that was used to construct the regex. Compare to toString(). */
  getOriginalString(): string | null {
    return this.originalString;
  }

  /** Constructs string from parsed regular expression. */
  toString(): string {
    const b: string[] = [];
    this.toStringBuilder(b);
    return b.join("");
  }

  /** @internal */
  toStringBuilder(b: string[]): void {
    switch (this.kind) {
      case Kind.REGEXP_UNION:
        b.push("(");
        this.exp1.toStringBuilder(b);
        b.push("|");
        this.exp2.toStringBuilder(b);
        b.push(")");
        break;
      case Kind.REGEXP_CONCATENATION:
        this.exp1.toStringBuilder(b);
        this.exp2.toStringBuilder(b);
        break;
      case Kind.REGEXP_INTERSECTION:
        b.push("(");
        this.exp1.toStringBuilder(b);
        b.push("&");
        this.exp2.toStringBuilder(b);
        b.push(")");
        break;
      case Kind.REGEXP_OPTIONAL:
        b.push("(");
        this.exp1.toStringBuilder(b);
        b.push(")?");
        break;
      case Kind.REGEXP_REPEAT:
        b.push("(");
        this.exp1.toStringBuilder(b);
        b.push(")*");
        break;
      case Kind.REGEXP_REPEAT_MIN:
        b.push("(");
        this.exp1.toStringBuilder(b);
        b.push("){" + this.min + ",}");
        break;
      case Kind.REGEXP_REPEAT_MINMAX:
        b.push("(");
        this.exp1.toStringBuilder(b);
        b.push("){" + this.min + "," + this.max + "}");
        break;
      case Kind.REGEXP_COMPLEMENT:
        b.push("~(");
        this.exp1.toStringBuilder(b);
        b.push(")");
        break;
      case Kind.REGEXP_CHAR:
        b.push("\\");
        appendCp(b, this.c);
        break;
      case Kind.REGEXP_CHAR_RANGE:
        b.push("[\\");
        appendCp(b, this.from);
        b.push("-\\");
        appendCp(b, this.to);
        b.push("]");
        break;
      case Kind.REGEXP_ANYCHAR:
        b.push(".");
        break;
      case Kind.REGEXP_EMPTY:
        b.push("#");
        break;
      case Kind.REGEXP_STRING:
        b.push('"' + this.s + '"');
        break;
      case Kind.REGEXP_ANYSTRING:
        b.push("@");
        break;
      case Kind.REGEXP_AUTOMATON:
        b.push("<" + this.s + ">");
        break;
      case Kind.REGEXP_INTERVAL: {
        const s1 = String(this.min);
        const s2 = String(this.max);
        b.push("<");
        if (this.digits > 0) for (let i = s1.length; i < this.digits; i++) b.push("0");
        b.push(s1 + "-");
        if (this.digits > 0) for (let i = s2.length; i < this.digits; i++) b.push("0");
        b.push(s2 + ">");
        break;
      }
    }
  }

  /** Like toString(), but more verbose (for debugging). */
  toStringTree(): string {
    const b: string[] = [];
    this.toStringTreeImpl(b, "");
    return b.join("");
  }

  /** @internal */
  toStringTreeImpl(b: string[], indent: string): void {
    const name = Kind[this.kind];
    switch (this.kind) {
      case Kind.REGEXP_UNION:
      case Kind.REGEXP_CONCATENATION:
      case Kind.REGEXP_INTERSECTION:
        b.push(indent + name + "\n");
        this.exp1.toStringTreeImpl(b, indent + "  ");
        this.exp2.toStringTreeImpl(b, indent + "  ");
        break;
      case Kind.REGEXP_OPTIONAL:
      case Kind.REGEXP_REPEAT:
      case Kind.REGEXP_COMPLEMENT:
        b.push(indent + name + "\n");
        this.exp1.toStringTreeImpl(b, indent + "  ");
        break;
      case Kind.REGEXP_REPEAT_MIN:
        b.push(indent + name + " min=" + this.min + "\n");
        this.exp1.toStringTreeImpl(b, indent + "  ");
        break;
      case Kind.REGEXP_REPEAT_MINMAX:
        b.push(indent + name + " min=" + this.min + " max=" + this.max + "\n");
        this.exp1.toStringTreeImpl(b, indent + "  ");
        break;
      case Kind.REGEXP_CHAR:
        b.push(indent + name + " char=");
        appendCp(b, this.c);
        b.push("\n");
        break;
      case Kind.REGEXP_CHAR_RANGE:
        b.push(indent + name + " from=");
        appendCp(b, this.from);
        b.push(" to=");
        appendCp(b, this.to);
        b.push("\n");
        break;
      case Kind.REGEXP_ANYCHAR:
      case Kind.REGEXP_EMPTY:
      case Kind.REGEXP_ANYSTRING:
      case Kind.REGEXP_AUTOMATON:
        b.push(indent + name + "\n");
        break;
      case Kind.REGEXP_STRING:
        b.push(indent + name + " string=" + this.s + "\n");
        break;
      case Kind.REGEXP_INTERVAL: {
        const s1 = String(this.min);
        const s2 = String(this.max);
        b.push(indent + name + "<");
        if (this.digits > 0) for (let i = s1.length; i < this.digits; i++) b.push("0");
        b.push(s1 + "-");
        if (this.digits > 0) for (let i = s2.length; i < this.digits; i++) b.push("0");
        b.push(s2 + ">\n");
        break;
      }
    }
  }

  /** Returns set of automaton identifiers that occur in this regular expression. */
  getIdentifiers(): Set<string> {
    const set = new Set<string>();
    this.getIdentifiersInto(set);
    return set;
  }

  /** @internal */
  getIdentifiersInto(set: Set<string>): void {
    switch (this.kind) {
      case Kind.REGEXP_UNION:
      case Kind.REGEXP_CONCATENATION:
      case Kind.REGEXP_INTERSECTION:
        this.exp1.getIdentifiersInto(set);
        this.exp2.getIdentifiersInto(set);
        break;
      case Kind.REGEXP_OPTIONAL:
      case Kind.REGEXP_REPEAT:
      case Kind.REGEXP_REPEAT_MIN:
      case Kind.REGEXP_REPEAT_MINMAX:
      case Kind.REGEXP_COMPLEMENT:
        this.exp1.getIdentifiersInto(set);
        break;
      case Kind.REGEXP_AUTOMATON:
        set.add(this.s);
        break;
      default:
    }
  }

  private static make(kind: Kind): RegExp {
    const r = new RegExp();
    r.kind = kind;
    return r;
  }

  /** @internal */
  static makeUnion(exp1: RegExp, exp2: RegExp): RegExp {
    const r = RegExp.make(Kind.REGEXP_UNION);
    r.exp1 = exp1;
    r.exp2 = exp2;
    return r;
  }

  /** @internal */
  static makeConcatenation(exp1: RegExp, exp2: RegExp): RegExp {
    const isCS = (e: RegExp) => e.kind === Kind.REGEXP_CHAR || e.kind === Kind.REGEXP_STRING;
    if (isCS(exp1) && isCS(exp2)) return RegExp.makeStringOf(exp1, exp2);
    const r = RegExp.make(Kind.REGEXP_CONCATENATION);
    if (exp1.kind === Kind.REGEXP_CONCATENATION && isCS(exp1.exp2) && isCS(exp2)) {
      r.exp1 = exp1.exp1;
      r.exp2 = RegExp.makeStringOf(exp1.exp2, exp2);
    } else if (isCS(exp1) && exp2.kind === Kind.REGEXP_CONCATENATION && isCS(exp2.exp1)) {
      r.exp1 = RegExp.makeStringOf(exp1, exp2.exp1);
      r.exp2 = exp2.exp2;
    } else {
      r.exp1 = exp1;
      r.exp2 = exp2;
    }
    return r;
  }

  private static makeStringOf(exp1: RegExp, exp2: RegExp): RegExp {
    const b: string[] = [];
    if (exp1.kind === Kind.REGEXP_STRING) b.push(exp1.s);
    else appendCp(b, exp1.c);
    if (exp2.kind === Kind.REGEXP_STRING) b.push(exp2.s);
    else appendCp(b, exp2.c);
    return RegExp.makeString(b.join(""));
  }

  /** @internal */
  static makeIntersection(exp1: RegExp, exp2: RegExp): RegExp {
    const r = RegExp.make(Kind.REGEXP_INTERSECTION);
    r.exp1 = exp1;
    r.exp2 = exp2;
    return r;
  }

  /** @internal */
  static makeOptional(exp: RegExp): RegExp {
    const r = RegExp.make(Kind.REGEXP_OPTIONAL);
    r.exp1 = exp;
    return r;
  }

  /** @internal */
  static makeRepeat(exp: RegExp): RegExp {
    const r = RegExp.make(Kind.REGEXP_REPEAT);
    r.exp1 = exp;
    return r;
  }

  /** @internal */
  static makeRepeatMin(exp: RegExp, min: number): RegExp {
    const r = RegExp.make(Kind.REGEXP_REPEAT_MIN);
    r.exp1 = exp;
    r.min = min;
    return r;
  }

  /** @internal */
  static makeRepeatMinMax(exp: RegExp, min: number, max: number): RegExp {
    const r = RegExp.make(Kind.REGEXP_REPEAT_MINMAX);
    r.exp1 = exp;
    r.min = min;
    r.max = max;
    return r;
  }

  /** @internal */
  static makeComplement(exp: RegExp): RegExp {
    const r = RegExp.make(Kind.REGEXP_COMPLEMENT);
    r.exp1 = exp;
    return r;
  }

  /** @internal */
  static makeChar(c: number): RegExp {
    const r = RegExp.make(Kind.REGEXP_CHAR);
    r.c = c;
    return r;
  }

  /** @internal */
  static makeCharRange(from: number, to: number): RegExp {
    if (from > to) throw new IllegalArgumentException("invalid range: from (" + from + ") cannot be > to (" + to + ")");
    const r = RegExp.make(Kind.REGEXP_CHAR_RANGE);
    r.from = from;
    r.to = to;
    return r;
  }

  /** @internal */
  static makeAnyChar(): RegExp {
    return RegExp.make(Kind.REGEXP_ANYCHAR);
  }

  /** @internal */
  static makeEmpty(): RegExp {
    return RegExp.make(Kind.REGEXP_EMPTY);
  }

  /** @internal */
  static makeString(s: string): RegExp {
    const r = RegExp.make(Kind.REGEXP_STRING);
    r.s = s;
    return r;
  }

  /** @internal */
  static makeAnyString(): RegExp {
    return RegExp.make(Kind.REGEXP_ANYSTRING);
  }

  /** @internal */
  static makeAutomaton(s: string): RegExp {
    const r = RegExp.make(Kind.REGEXP_AUTOMATON);
    r.s = s;
    return r;
  }

  /** @internal */
  static makeInterval(min: number, max: number, digits: number): RegExp {
    const r = RegExp.make(Kind.REGEXP_INTERVAL);
    r.min = min;
    r.max = max;
    r.digits = digits;
    return r;
  }

  private peek(s: string): boolean {
    return this.more() && s.indexOf(String.fromCodePoint(this.originalString!.codePointAt(this.pos)!)) !== -1;
  }

  private match(c: number): boolean {
    const o = this.originalString!;
    if (this.pos >= o.length) return false;
    if (o.codePointAt(this.pos) === c) {
      this.pos += charCount(c);
      return true;
    }
    return false;
  }

  private more(): boolean {
    return this.pos < this.originalString!.length;
  }

  private next(): number {
    if (!this.more()) throw new IllegalArgumentException("unexpected end-of-string");
    const ch = this.originalString!.codePointAt(this.pos)!;
    this.pos += charCount(ch);
    return ch;
  }

  private check(flag: number): boolean {
    return (this.flags & flag) !== 0;
  }

  /** @internal */
  parseUnionExp(): RegExp {
    let e = this.parseInterExp();
    if (this.match(0x7c /* | */)) e = RegExp.makeUnion(e, this.parseUnionExp());
    return e;
  }

  /** @internal */
  parseInterExp(): RegExp {
    let e = this.parseConcatExp();
    if (this.check(RegExp.INTERSECTION) && this.match(0x26 /* & */)) e = RegExp.makeIntersection(e, this.parseInterExp());
    return e;
  }

  /** @internal */
  parseConcatExp(): RegExp {
    let e = this.parseRepeatExp();
    if (this.more() && !this.peek(")|") && (!this.check(RegExp.INTERSECTION) || !this.peek("&"))) {
      e = RegExp.makeConcatenation(e, this.parseConcatExp());
    }
    return e;
  }

  /** @internal */
  parseRepeatExp(): RegExp {
    let e = this.parseComplExp();
    while (this.peek("?*+{")) {
      if (this.match(0x3f /* ? */)) e = RegExp.makeOptional(e);
      else if (this.match(0x2a /* * */)) e = RegExp.makeRepeat(e);
      else if (this.match(0x2b /* + */)) e = RegExp.makeRepeatMin(e, 1);
      else if (this.match(0x7b /* { */)) {
        let start = this.pos;
        while (this.peek("0123456789")) this.next();
        if (start === this.pos) throw new IllegalArgumentException("integer expected at position " + this.pos);
        const n = parseInt10(this.originalString!.substring(start, this.pos));
        let m = -1;
        if (this.match(0x2c /* , */)) {
          start = this.pos;
          while (this.peek("0123456789")) this.next();
          if (start !== this.pos) m = parseInt10(this.originalString!.substring(start, this.pos));
        } else m = n;
        if (!this.match(0x7d /* } */)) throw new IllegalArgumentException("expected '}' at position " + this.pos);
        if (m === -1) e = RegExp.makeRepeatMin(e, n);
        else e = RegExp.makeRepeatMinMax(e, n, m);
      }
    }
    return e;
  }

  /** @internal */
  parseComplExp(): RegExp {
    if (this.check(RegExp.COMPLEMENT) && this.match(0x7e /* ~ */)) return RegExp.makeComplement(this.parseComplExp());
    return this.parseCharClassExp();
  }

  /** @internal */
  parseCharClassExp(): RegExp {
    if (this.match(0x5b /* [ */)) {
      let negate = false;
      if (this.match(0x5e /* ^ */)) negate = true;
      let e = this.parseCharClasses();
      if (negate) e = RegExp.makeIntersection(RegExp.makeAnyChar(), RegExp.makeComplement(e));
      if (!this.match(0x5d /* ] */)) throw new IllegalArgumentException("expected ']' at position " + this.pos);
      return e;
    }
    return this.parseSimpleExp();
  }

  /** @internal */
  parseCharClasses(): RegExp {
    let e = this.parseCharClass();
    while (this.more() && !this.peek("]")) e = RegExp.makeUnion(e, this.parseCharClass());
    return e;
  }

  /** @internal */
  parseCharClass(): RegExp {
    const c = this.parseCharExp();
    if (this.match(0x2d /* - */)) return RegExp.makeCharRange(c, this.parseCharExp());
    return RegExp.makeChar(c);
  }

  /** @internal */
  parseSimpleExp(): RegExp {
    const o = this.originalString!;
    if (this.match(0x2e /* . */)) return RegExp.makeAnyChar();
    else if (this.check(RegExp.EMPTY) && this.match(0x23 /* # */)) return RegExp.makeEmpty();
    else if (this.check(RegExp.ANYSTRING) && this.match(0x40 /* @ */)) return RegExp.makeAnyString();
    else if (this.match(0x22 /* " */)) {
      const start = this.pos;
      while (this.more() && !this.peek('"')) this.next();
      if (!this.match(0x22)) throw new IllegalArgumentException("expected '\"' at position " + this.pos);
      return RegExp.makeString(o.substring(start, this.pos - 1));
    } else if (this.match(0x28 /* ( */)) {
      if (this.match(0x29 /* ) */)) return RegExp.makeString("");
      const e = this.parseUnionExp();
      if (!this.match(0x29)) throw new IllegalArgumentException("expected ')' at position " + this.pos);
      return e;
    } else if ((this.check(RegExp.AUTOMATON) || this.check(RegExp.INTERVAL)) && this.match(0x3c /* < */)) {
      const start = this.pos;
      while (this.more() && !this.peek(">")) this.next();
      if (!this.match(0x3e /* > */)) throw new IllegalArgumentException("expected '>' at position " + this.pos);
      const s = o.substring(start, this.pos - 1);
      const i = s.indexOf("-");
      if (i === -1) {
        if (!this.check(RegExp.AUTOMATON)) throw new IllegalArgumentException("interval syntax error at position " + (this.pos - 1));
        return RegExp.makeAutomaton(s);
      } else {
        if (!this.check(RegExp.INTERVAL)) throw new IllegalArgumentException("illegal identifier at position " + (this.pos - 1));
        try {
          if (i === 0 || i === s.length - 1 || i !== s.lastIndexOf("-")) throw new NumberFormatException();
          const smin = s.substring(0, i);
          const smax = s.substring(i + 1, s.length);
          let imin = parseInt10(smin);
          let imax = parseInt10(smax);
          const digits = smin.length === smax.length ? smin.length : 0;
          if (imin > imax) {
            const t = imin;
            imin = imax;
            imax = t;
          }
          return RegExp.makeInterval(imin, imax, digits);
        } catch (e) {
          if (e instanceof NumberFormatException) {
            throw new IllegalArgumentException("interval syntax error at position " + (this.pos - 1));
          }
          throw e;
        }
      }
    }
    return RegExp.makeChar(this.parseCharExp());
  }

  /** @internal */
  parseCharExp(): number {
    this.match(0x5c /* \ */);
    return this.next();
  }
}
