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

// Port of org.apache.lucene.analysis.util.CharArraySet (Lucene 5.2.1).
// Deviations: does not extend AbstractSet; it is an Iterable of char[] (Uint16Array copies) with the Set methods the port needs
// (contains / add / addAll / size / clear / iteration / toString). add/contains accept a char[] (Uint16Array), a string or any other
// object (converted with toString), like the Java overloads.

import { NullPointerException, UnsupportedOperationException } from "../../errors.js";
import { CharArrayMap, type CharArrayMapKey } from "./CharArrayMap.js";

const PLACEHOLDER = {};

function newString(a: Uint16Array): string {
  let s = "";
  for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, Math.min(a.length, i + 8192)));
  return s;
}

/**
 * A simple class that stores Strings as char[]'s in a hash table. Note that this is not a general purpose class. For example, it cannot
 * remove items from the set, nor does it resize its hash table to be smaller, etc. It is designed to be quick to test if a char[] is in the
 * set without the necessity of converting it to a String first.
 */
export class CharArraySet implements Iterable<Uint16Array> {
  private static EMPTY_SET_: CharArraySet | null = null;

  /** An empty immutable set. */
  static get EMPTY_SET(): CharArraySet {
    if (CharArraySet.EMPTY_SET_ === null) CharArraySet.EMPTY_SET_ = new CharArraySet(CharArrayMap.emptyMap<object>());
    return CharArraySet.EMPTY_SET_;
  }

  /** @internal */
  readonly map: CharArrayMap<object>;
  private readOnlyView: boolean;

  /** Create set with enough capacity to hold startSize terms; ignoreCase: false to be case sensitive, true to ignore case. */
  constructor(startSize: number, ignoreCase: boolean);
  /** Creates a set from a Collection of objects. */
  constructor(c: Iterable<unknown> & { length?: number; size?: number | (() => number) }, ignoreCase: boolean);
  /** @internal wraps a map */
  constructor(map: CharArrayMap<object>);
  constructor(a: number | Iterable<unknown> | CharArrayMap<object>, ignoreCase?: boolean) {
    this.readOnlyView = false;
    if (a instanceof CharArrayMap) {
      this.map = a;
    } else if (typeof a === "number") {
      this.map = new CharArrayMap<object>(a, ignoreCase!);
    } else {
      const items = Array.from(a);
      this.map = new CharArrayMap<object>(items.length, ignoreCase!);
      this.addAll(items);
    }
  }

  /** @internal the keySet() view of a map: iterable, add* throw UnsupportedOperationException */
  static unmodifiableView(map: CharArrayMap<unknown>): CharArraySet {
    const s = new CharArraySet(map as unknown as CharArrayMap<object>);
    s.readOnlyView = true;
    return s;
  }

  /** Clears all entries in this set. This method is supported for reusing, but not {@link Set#remove}. */
  clear(): void {
    this.map.clear();
  }

  /** true if the chars[off:off+len] is in the set; or if o is a string / char[] / other object (converted with toString), the whole key */
  contains(o: CharArrayMapKey, off?: number, len?: number): boolean {
    if (o instanceof Uint16Array) return off === undefined ? this.map.containsKey(o, 0, o.length) : this.map.containsKey(o, off, len);
    if (o === null || o === undefined) throw new NullPointerException();
    return this.map.containsKey(String(o));
  }

  /** Add this object (a char[] is used as is, anything else is converted with toString). @returns true if o was added (not already present) */
  add(o: CharArrayMapKey): boolean {
    if (this.readOnlyView) throw new UnsupportedOperationException();
    return this.map.put(o, PLACEHOLDER) === null;
  }

  /** Adds all items of the collection; returns true if the set changed */
  addAll(c: Iterable<unknown>): boolean {
    let modified = false;
    for (const e of c) modified = this.add(e as CharArrayMapKey) || modified;
    return modified;
  }

  remove(_o: unknown): boolean {
    throw new UnsupportedOperationException();
  }

  size(): number {
    return this.map.size();
  }

  isEmpty(): boolean {
    return this.map.size() === 0;
  }

  /** Returns an unmodifiable {@link CharArraySet}. This allows to provide unmodifiable views of internal sets for "read-only" use. */
  static unmodifiableSet(set: CharArraySet): CharArraySet {
    if (set === null || set === undefined) throw new NullPointerException("Given set is null");
    if (set === CharArraySet.EMPTY_SET) return CharArraySet.EMPTY_SET;
    if (CharArrayMap.isUnmodifiable(set.map)) return set;
    return new CharArraySet(CharArrayMap.unmodifiableMap(set.map));
  }

  /** Returns a copy of the given set as a {@link CharArraySet}. If the given set is a {@link CharArraySet} the ignoreCase property will be preserved. */
  static copy(set: Iterable<unknown>): CharArraySet {
    if (set === CharArraySet.EMPTY_SET) return CharArraySet.EMPTY_SET;
    if (set instanceof CharArraySet) return new CharArraySet(CharArrayMap.copy(set.map));
    const items = Array.from(set);
    return new CharArraySet(items as unknown as Iterable<unknown>, false);
  }

  /** Returns an iterator over the set: copies of the stored char[] keys */
  [Symbol.iterator](): Iterator<Uint16Array> {
    return this.map.originalKeySet()[Symbol.iterator]();
  }

  toString(): string {
    let sb = "[";
    for (const item of this) {
      if (sb.length > 1) sb += ", ";
      sb += newString(item);
    }
    return sb + "]";
  }
}
