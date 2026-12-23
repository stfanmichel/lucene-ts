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

// Port of org.apache.lucene.util.automaton.CharacterRunAutomaton (Lucene 5.2.1).

import type { Automaton } from "./Automaton.js";
import { Operations } from "./Operations.js";
import { RunAutomaton } from "./RunAutomaton.js";

/** Automaton representation for matching char[]. */
export class CharacterRunAutomaton extends RunAutomaton {
  /** Construct specifying maxDeterminizedStates. */
  constructor(a: Automaton, maxDeterminizedStates: number = Operations.DEFAULT_MAX_DETERMINIZED_STATES) {
    super(a, 0x10ffff, false, maxDeterminizedStates);
  }

  /** Returns true if the given string is accepted by this automaton, or the UTF-16 chars s[offset..offset+length). */
  run(s: string | Uint16Array, offset?: number, length?: number): boolean {
    let p = this.initial;
    if (typeof s === "string") {
      const l = s.length;
      for (let i = 0, cp = 0; i < l; i += cp > 0xffff ? 2 : 1) {
        p = this.step(p, (cp = s.codePointAt(i)!));
        if (p === -1) return false;
      }
    } else {
      const l = offset! + length!;
      for (let i = offset!, cp = 0; i < l; i += cp > 0xffff ? 2 : 1) {
        const hi = s[i]!;
        if (hi >= 0xd800 && hi <= 0xdbff && i + 1 < l && s[i + 1]! >= 0xdc00 && s[i + 1]! <= 0xdfff) {
          cp = 0x10000 + ((hi - 0xd800) << 10) + (s[i + 1]! - 0xdc00);
        } else {
          cp = hi;
        }
        p = this.step(p, cp);
        if (p === -1) return false;
      }
    }
    return this.accept[p]!;
  }
}
