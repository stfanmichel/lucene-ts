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

// Helper (no Java counterpart): java.util.Map<Term,TermContext> semantics (Term.equals/hashCode) for the span queries.

import type { Term } from "../../index/Term.js";
import type { TermContext } from "../../index/TermContext.js";

function termKey(t: Term): string {
  const b = t.bytes();
  let s = t.field() + "\u0000";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b.bytes[b.offset + i]! & 0xff);
  return s;
}

/** A Map&lt;Term,TermContext&gt; keyed by the term's value (field + bytes). */
export class TermContextMap {
  private readonly map = new Map<string, TermContext>();

  get(term: Term): TermContext | null {
    return this.map.get(termKey(term)) ?? null;
  }

  put(term: Term, ctx: TermContext): void {
    this.map.set(termKey(term), ctx);
  }

  containsKey(term: Term): boolean {
    return this.map.has(termKey(term));
  }
}
