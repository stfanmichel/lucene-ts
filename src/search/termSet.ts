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

// Helper (no Java counterpart): java.util.Set<Term> semantics (Term.equals/hashCode) on a JS Set, which only knows identity.

import type { Term } from "../index/Term.js";

function termKey(t: Term): string {
  const b = t.bytes();
  let s = t.field() + "\u0000";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b.bytes[b.offset + i]! & 0xff);
  return s;
}

// value-key index per Set, so that repeated addTerm calls on a big set are O(1) instead of O(n); rebuilt when the set was changed by other means
const indexes = new WeakMap<Set<Term>, Set<string>>();

/** Adds <code>term</code> to <code>terms</code> unless an equal term is already present (Java Set.add). */
export function addTerm(terms: Set<Term>, term: Term): boolean {
  let idx = indexes.get(terms);
  if (idx === undefined || idx.size !== terms.size) {
    idx = new Set<string>();
    for (const t of terms) idx.add(termKey(t));
    indexes.set(terms, idx);
  }
  const key = termKey(term);
  if (idx.has(key)) return false;
  idx.add(key);
  terms.add(term);
  return true;
}
