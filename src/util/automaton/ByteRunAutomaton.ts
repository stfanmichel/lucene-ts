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

// Port of org.apache.lucene.util.automaton.ByteRunAutomaton (Lucene 5.2.1).

import type { Automaton } from "./Automaton.js";
import { Operations } from "./Operations.js";
import { RunAutomaton } from "./RunAutomaton.js";
import { UTF32ToUTF8 } from "./UTF32ToUTF8.js";

/** {@link RunAutomaton} specialized for byte[]. */
export class ByteRunAutomaton extends RunAutomaton {
  /** Converts incoming automaton which is assumed to be a DFA over an alphabet of code points into a DFA over an alphabet of byte (UTF-8 encoded) (unless isBinary). */
  constructor(a: Automaton, isBinary = false, maxDeterminizedStates: number = Operations.DEFAULT_MAX_DETERMINIZED_STATES) {
    super(isBinary ? a : new UTF32ToUTF8().convert(a), 256, true, maxDeterminizedStates);
  }

  /** Returns true if the given byte array is accepted by this automaton */
  run(s: Uint8Array, offset: number, length: number): boolean {
    let p = this.initial;
    const l = offset + length;
    for (let i = offset; i < l; i++) {
      p = this.step(p, s[i]! & 0xff);
      if (p === -1) return false;
    }
    return this.accept[p]!;
  }
}
