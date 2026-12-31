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

// Port of org.apache.lucene.analysis.util.CharArrayMap (Lucene 5.2.1).
// Deviations: char[] is a Uint16Array and CharSequence is a string; Java's put/get/containsKey overloads are single methods dispatching on the
// argument type; the AbstractMap/AbstractSet superclasses are not reproduced (the map is iterable over [key: Uint16Array, value] entries);
// the open-addressing hash layout and int hash arithmetic are identical to Java so that iteration order is the same.

import { NullPointerException, UnsupportedOperationException } from "../../errors.js";
import { lassert } from "../../util/assertions.js";
import { Character } from "../../util/Character.js";
import { CharacterUtils } from "./CharacterUtils.js";
import { CharArraySet } from "./CharArraySet.js";

const INIT_SIZE = 8;

/** Key accepted by the lookup/put methods: a char[] (Uint16Array), or anything else which is converted via toString (string, CharSequence). */
export type CharArrayMapKey = Uint16Array | string | { toString(): string };

function toCharArray(s: string): Uint16Array {
  const a = new Uint16Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

function newString(a: Uint16Array): string {
  let s = "";
  for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, Math.min(a.length, i + 8192)));
  return s;
}

/**
 * A simple class that stores key Strings as char[]'s in a hash table. Note that this is not a general purpose class. For example, it cannot
 * remove items from the map, nor does it resize its hash table to be smaller, etc. It is designed to be quick to retrieve items by char[]
 * keys without the necessity of converting to a String first.
 */
export class CharArrayMap<V> implements Iterable<[Uint16Array, V]> {
  private static EMPTY_MAP_: CharArrayMap<unknown> | null = null;

  private readonly charUtils: CharacterUtils;
  private ignoreCase: boolean;
  private count = 0;
  /** @internal */ keys: (Uint16Array | null)[];
  /** @internal */ values: (V | null)[];

  /** Create map with enough capacity to hold startSize terms; ignoreCase: false to be case sensitive, true to ignore case. */
  constructor(startSize: number, ignoreCase: boolean);
  /** Creates a map from the mappings in another map. */
  constructor(c: Iterable<[unknown, V]> | Map<unknown, V>, ignoreCase: boolean);
  /** @internal copy constructor sharing the arrays */
  constructor(toCopy: CharArrayMap<V>);
  constructor(a: number | Iterable<[unknown, V]> | Map<unknown, V> | CharArrayMap<V>, ignoreCase?: boolean) {
    if (a instanceof CharArrayMap && ignoreCase === undefined) {
      this.keys = a.keys;
      this.values = a.values;
      this.ignoreCase = a.ignoreCase;
      this.count = a.count;
      this.charUtils = a.charUtils;
      return;
    }
    let startSize: number;
    let entries: Iterable<[unknown, V]> | null = null;
    if (typeof a === "number") {
      startSize = a;
    } else {
      const arr = Array.from(a as Iterable<[unknown, V]>);
      startSize = arr.length;
      entries = arr;
    }
    this.ignoreCase = ignoreCase!;
    let size = INIT_SIZE;
    // [ceil(startSize / 0.75)] <= size
    while (startSize + (startSize >> 2) > size) size <<= 1;
    this.keys = new Array<Uint16Array | null>(size).fill(null);
    this.values = new Array<V | null>(size).fill(null);
    this.charUtils = CharacterUtils.getInstance();
    if (entries !== null) this.putAll(entries);
  }

  /** Clears all entries in this map. This method is supported for reusing, but not {@link Map#remove}. */
  clear(): void {
    this.count = 0;
    this.keys.fill(null);
    this.values.fill(null);
  }

  /** true if the chars[off:off+len] is in the keySet; or the string / char[] key (the whole array) when off/len are omitted */
  containsKey(text: CharArrayMapKey, off?: number, len?: number): boolean {
    if (text instanceof Uint16Array) {
      if (off === undefined) return this.containsKey(text, 0, text.length);
      return this.keys[this.getSlotChars(text, off, len!)] !== null;
    }
    if (text === null || text === undefined) throw new NullPointerException();
    return this.keys[this.getSlotSeq(String(text))] !== null;
  }

  /** returns the value of the mapping of chars[off:off+len], or the string / char[] key */
  get(text: CharArrayMapKey, off?: number, len?: number): V | null {
    if (text instanceof Uint16Array) {
      if (off === undefined) return this.get(text, 0, text.length);
      return this.values[this.getSlotChars(text, off, len!)]!;
    }
    if (text === null || text === undefined) throw new NullPointerException();
    return this.values[this.getSlotSeq(String(text))]!;
  }

  private getSlotChars(text: Uint16Array, off: number, len: number): number {
    let code = this.getHashCodeChars(text, off, len);
    let pos = code & (this.keys.length - 1);
    let text2 = this.keys[pos]!;
    if (text2 !== null && !this.equalsChars(text, off, len, text2)) {
      const inc = (((code >> 8) + code) | 1) | 0;
      do {
        code = (code + inc) | 0;
        pos = code & (this.keys.length - 1);
        text2 = this.keys[pos]!;
      } while (text2 !== null && !this.equalsChars(text, off, len, text2));
    }
    return pos;
  }

  /** Returns true if the String is in the set */
  private getSlotSeq(text: string): number {
    let code = this.getHashCodeSeq(text);
    let pos = code & (this.keys.length - 1);
    let text2 = this.keys[pos]!;
    if (text2 !== null && !this.equalsSeq(text, text2)) {
      const inc = (((code >> 8) + code) | 1) | 0;
      do {
        code = (code + inc) | 0;
        pos = code & (this.keys.length - 1);
        text2 = this.keys[pos]!;
      } while (text2 !== null && !this.equalsSeq(text, text2));
    }
    return pos;
  }

  /**
   * Add the given mapping. A char[] key is used as is (and lower-cased in place when ignoreCase is set); other keys are converted with toString.
   * @returns the previous value, or null
   */
  put(o: CharArrayMapKey, value: V): V | null {
    if (o instanceof Uint16Array) return this.putChars(o, value);
    if (o === null || o === undefined) throw new NullPointerException();
    return this.putChars(toCharArray(String(o)), value);
  }

  /** @internal subclasses override */
  protected putChars(text: Uint16Array, value: V): V | null {
    if (this.ignoreCase) this.charUtils.toLowerCase(text, 0, text.length);
    const slot = this.getSlotChars(text, 0, text.length);
    if (this.keys[slot] !== null) {
      const oldValue = this.values[slot]!;
      this.values[slot] = value;
      return oldValue;
    }
    this.keys[slot] = text;
    this.values[slot] = value;
    this.count++;
    if (this.count + (this.count >> 2) > this.keys.length) this.rehash();
    return null;
  }

  /** Copies all of the mappings from the specified map to this map. */
  putAll(m: Iterable<[unknown, V]> | Map<unknown, V>): void {
    for (const [k, v] of m as Iterable<[unknown, V]>) this.put(k as CharArrayMapKey, v);
  }

  private rehash(): void {
    lassert(() => this.keys.length === this.values.length);
    const newSize = 2 * this.keys.length;
    const oldkeys = this.keys;
    const oldvalues = this.values;
    this.keys = new Array<Uint16Array | null>(newSize).fill(null);
    this.values = new Array<V | null>(newSize).fill(null);
    for (let i = 0; i < oldkeys.length; i++) {
      const text = oldkeys[i]!;
      if (text !== null) {
        const slot = this.getSlotChars(text, 0, text.length);
        this.keys[slot] = text;
        this.values[slot] = oldvalues[i]!;
      }
    }
  }

  private equalsChars(text1: Uint16Array, off: number, len: number, text2: Uint16Array): boolean {
    if (len !== text2.length) return false;
    const limit = off + len;
    if (this.ignoreCase) {
      for (let i = 0; i < len; ) {
        const codePointAt = this.charUtils.codePointAt(text1, off + i, limit);
        if (Character.toLowerCase(codePointAt) !== this.charUtils.codePointAt(text2, i, text2.length)) return false;
        i += Character.charCount(codePointAt);
      }
    } else {
      for (let i = 0; i < len; i++) {
        if (text1[off + i] !== text2[i]) return false;
      }
    }
    return true;
  }

  private equalsSeq(text1: string, text2: Uint16Array): boolean {
    const len = text1.length;
    if (len !== text2.length) return false;
    if (this.ignoreCase) {
      for (let i = 0; i < len; ) {
        const codePointAt = this.charUtils.codePointAt(text1, i);
        if (Character.toLowerCase(codePointAt) !== this.charUtils.codePointAt(text2, i, text2.length)) return false;
        i += Character.charCount(codePointAt);
      }
    } else {
      for (let i = 0; i < len; i++) {
        if (text1.charCodeAt(i) !== text2[i]) return false;
      }
    }
    return true;
  }

  private getHashCodeChars(text: Uint16Array, offset: number, len: number): number {
    if (text === null) throw new NullPointerException();
    let code = 0;
    const stop = offset + len;
    if (this.ignoreCase) {
      for (let i = offset; i < stop; ) {
        const codePointAt = this.charUtils.codePointAt(text, i, stop);
        code = (Math.imul(code, 31) + Character.toLowerCase(codePointAt)) | 0;
        i += Character.charCount(codePointAt);
      }
    } else {
      for (let i = offset; i < stop; i++) code = (Math.imul(code, 31) + text[i]!) | 0;
    }
    return code;
  }

  private getHashCodeSeq(text: string): number {
    let code = 0;
    const len = text.length;
    if (this.ignoreCase) {
      for (let i = 0; i < len; ) {
        const codePointAt = this.charUtils.codePointAt(text, i);
        code = (Math.imul(code, 31) + Character.toLowerCase(codePointAt)) | 0;
        i += Character.charCount(codePointAt);
      }
    } else {
      for (let i = 0; i < len; i++) code = (Math.imul(code, 31) + text.charCodeAt(i)) | 0;
    }
    return code;
  }

  remove(_key: unknown): V | null {
    throw new UnsupportedOperationException();
  }

  size(): number {
    return this.count;
  }

  isEmpty(): boolean {
    return this.count === 0;
  }

  toString(): string {
    let sb = "{";
    for (const e of this.entryEntries()) {
      if (sb.length > 1) sb += ", ";
      sb += e;
    }
    return sb + "}";
  }

  /** "key=value" strings, as printed by Java's MapEntry.toString() */
  private *entryEntries(): Generator<string> {
    for (let pos = 0; pos < this.keys.length; pos++) {
      const k = this.keys[pos];
      if (k === null) continue;
      const v = this.values[pos];
      yield newString(k) + "=" + (v === (this as unknown) ? "(this Map)" : String(v === null ? "null" : v));
    }
  }

  private keySet_: CharArraySet | null = null;

  /** @internal */
  protected allowModifyEntries(): boolean {
    return true;
  }

  /** Iterates over [key (a copy of the char[]), value] in hash table order (the order of Java's entrySet()). */
  *[Symbol.iterator](): Generator<[Uint16Array, V]> {
    for (let pos = 0; pos < this.keys.length; pos++) {
      const k = this.keys[pos];
      if (k !== null) yield [k.slice(), this.values[pos]!];
    }
  }

  /** Java's entrySet().iterator(): the extended {@link EntryIterator} */
  entryIterator(): EntryIterator<V> {
    return new EntryIterator<V>(this, this.allowModifyEntries());
  }

  /** Returns an {@link CharArraySet} view on the map's keys. The set will use the same {@code matchVersion} as this map. */
  keySet(): CharArraySet {
    if (this.keySet_ === null) {
      // prevent adding of entries
      this.keySet_ = CharArraySet.unmodifiableView(this as unknown as CharArrayMap<unknown>);
    }
    return this.keySet_;
  }

  /** @internal Java's originalKeySet(): iterates over copies of the keys */
  originalKeySet(): Iterable<Uint16Array> {
    const self = this;
    return {
      *[Symbol.iterator]() {
        for (const [k] of self) yield k;
      },
    };
  }

  /** Returns an unmodifiable {@link CharArrayMap}. This allows to provide unmodifiable views of internal map for "read-only" use. */
  static unmodifiableMap<V>(map: CharArrayMap<V>): CharArrayMap<V> {
    if (map === null || map === undefined) throw new NullPointerException("Given map is null");
    if (map === CharArrayMap.emptyMap<V>() || map.isEmpty()) return CharArrayMap.emptyMap<V>();
    if (map instanceof UnmodifiableCharArrayMap) return map;
    return new UnmodifiableCharArrayMap<V>(map);
  }

  /** Returns a copy of the given map as a {@link CharArrayMap}. If the given map is a {@link CharArrayMap} the ignoreCase property will be preserved. */
  static copy<V>(map: Iterable<[unknown, V]> | Map<unknown, V> | CharArrayMap<V>): CharArrayMap<V> {
    if (map === CharArrayMap.EMPTY_MAP_) return CharArrayMap.emptyMap<V>();
    if (map instanceof CharArrayMap) {
      const m = map;
      const keys = m.keys.slice();
      const values = m.values.slice();
      const r = new CharArrayMap<V>(m);
      r.keys = keys;
      r.values = values;
      return r;
    }
    return new CharArrayMap<V>(map, false);
  }

  /** Returns an empty, unmodifiable map. */
  static emptyMap<V>(): CharArrayMap<V> {
    if (CharArrayMap.EMPTY_MAP_ === null) CharArrayMap.EMPTY_MAP_ = new EmptyCharArrayMap<unknown>();
    return CharArrayMap.EMPTY_MAP_ as CharArrayMap<V>;
  }

  /** @internal */
  static isUnmodifiable(map: CharArrayMap<unknown>): boolean {
    return map instanceof UnmodifiableCharArrayMap;
  }
}

/** public iterator class so efficient methods are exposed to users */
export class EntryIterator<V> {
  private pos = -1;
  private lastPos = 0;

  /** @internal */
  constructor(
    private readonly map: CharArrayMap<V>,
    private readonly allowModify: boolean
  ) {
    this.goNext();
  }

  private goNext(): void {
    this.lastPos = this.pos;
    this.pos++;
    while (this.pos < this.map.keys.length && this.map.keys[this.pos] === null) this.pos++;
  }

  hasNext(): boolean {
    return this.pos < this.map.keys.length;
  }

  /** gets the next key... do not modify the returned char[] */
  nextKey(): Uint16Array {
    this.goNext();
    return this.map.keys[this.lastPos]!;
  }

  /** gets the next key as a newly created String object */
  nextKeyString(): string {
    return newString(this.nextKey());
  }

  /** returns the value associated with the last key returned */
  currentValue(): V | null {
    return this.map.values[this.lastPos]!;
  }

  /** sets the value associated with the last key returned */
  setValue(value: V): V | null {
    if (!this.allowModify) throw new UnsupportedOperationException();
    const old = this.map.values[this.lastPos]!;
    this.map.values[this.lastPos] = value;
    return old;
  }

  /** returns [key copy, value] of the next entry */
  next(): [Uint16Array, V | null] {
    this.goNext();
    return [this.map.keys[this.lastPos]!.slice(), this.map.values[this.lastPos]!];
  }

  remove(): void {
    throw new UnsupportedOperationException();
  }
}

class UnmodifiableCharArrayMap<V> extends CharArrayMap<V> {
  constructor(map: CharArrayMap<V>) {
    super(map);
  }

  override clear(): void {
    throw new UnsupportedOperationException();
  }

  override put(_o: CharArrayMapKey, _val: V): V | null {
    throw new UnsupportedOperationException();
  }

  protected override putChars(_text: Uint16Array, _val: V): V | null {
    throw new UnsupportedOperationException();
  }

  protected override allowModifyEntries(): boolean {
    return false;
  }
}

class EmptyCharArrayMap<V> extends UnmodifiableCharArrayMap<V> {
  constructor() {
    super(new CharArrayMap<V>(0, false));
  }

  override containsKey(text: CharArrayMapKey, _off?: number, _len?: number): boolean {
    if (text === null || text === undefined) throw new NullPointerException();
    return false;
  }

  override get(text: CharArrayMapKey, _off?: number, _len?: number): V | null {
    if (text === null || text === undefined) throw new NullPointerException();
    return null;
  }
}
