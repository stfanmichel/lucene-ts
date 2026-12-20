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

/** Adds <code>term</code> to <code>terms</code> unless an equal term is already present (Java Set.add). */
export function addTerm(terms: Set<Term>, term: Term): boolean {
  for (const t of terms) {
    if (t.equals(term)) return false;
  }
  terms.add(term);
  return true;
}
