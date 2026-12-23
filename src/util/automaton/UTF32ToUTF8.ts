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

// Port of org.apache.lucene.util.automaton.UTF32ToUTF8 (Lucene 5.2.1).

import { lassert } from "../assertions.js";
import { Automaton, AutomatonBuilder } from "./Automaton.js";
import { Transition } from "./Transition.js";

const startCodes = [0, 128, 2048, 65536];
const endCodes = [127, 2047, 65535, 1114111];

const MASKS = new Int32Array(32);
{
  let v = 2;
  for (let i = 0; i < 32; i++) {
    MASKS[i] = (v - 1) | 0;
    v = (v * 2) | 0;
  }
}

class UTF8Byte {
  value = 0;
  bits = 0;
}

class UTF8Sequence {
  private readonly bytes: UTF8Byte[];
  len = 0;

  constructor() {
    this.bytes = [new UTF8Byte(), new UTF8Byte(), new UTF8Byte(), new UTF8Byte()];
  }

  byteAt(idx: number): number {
    return this.bytes[idx]!.value;
  }

  numBits(idx: number): number {
    return this.bytes[idx]!.bits;
  }

  set(code: number): void {
    if (code < 128) {
      // 0xxxxxxx
      this.bytes[0]!.value = code;
      this.bytes[0]!.bits = 7;
      this.len = 1;
    } else if (code < 2048) {
      // 110yyyxx 10xxxxxx
      this.bytes[0]!.value = (6 << 5) | (code >> 6);
      this.bytes[0]!.bits = 5;
      this.setRest(code, 1);
      this.len = 2;
    } else if (code < 65536) {
      // 1110yyyy 10yyyyxx 10xxxxxx
      this.bytes[0]!.value = (14 << 4) | (code >> 12);
      this.bytes[0]!.bits = 4;
      this.setRest(code, 2);
      this.len = 3;
    } else {
      // 11110zzz 10zzyyyy 10yyyyxx 10xxxxxx
      this.bytes[0]!.value = (30 << 3) | (code >> 18);
      this.bytes[0]!.bits = 3;
      this.setRest(code, 3);
      this.len = 4;
    }
  }

  private setRest(code: number, numBytes: number): void {
    for (let i = 0; i < numBytes; i++) {
      this.bytes[numBytes - i]!.value = 128 | (code & MASKS[5]!);
      this.bytes[numBytes - i]!.bits = 6;
      code = code >> 6;
    }
  }

  toString(): string {
    let b = "";
    for (let i = 0; i < this.len; i++) {
      if (i > 0) {
        b += " ";
      }
      b += this.bytes[i]!.value.toString(2);
    }
    return b;
  }
}

/** Converts UTF-32 automata to the equivalent UTF-8 representation. */
export class UTF32ToUTF8 {
  private readonly startUTF8 = new UTF8Sequence();
  private readonly endUTF8 = new UTF8Sequence();

  private readonly tmpUTF8a = new UTF8Sequence();
  private readonly tmpUTF8b = new UTF8Sequence();

  private utf8!: AutomatonBuilder;

  // Builds necessary utf8 edges between start & end
  convertOneEdge(start: number, end: number, startCodePoint: number, endCodePoint: number): void {
    this.startUTF8.set(startCodePoint);
    this.endUTF8.set(endCodePoint);
    this.build(start, end, this.startUTF8, this.endUTF8, 0);
  }

  private build(start: number, end: number, startUTF8: UTF8Sequence, endUTF8: UTF8Sequence, upto: number): void {
    // Break into start, middle, end:
    if (startUTF8.byteAt(upto) === endUTF8.byteAt(upto)) {
      // Degen case: lead with the same byte:
      if (upto === startUTF8.len - 1 && upto === endUTF8.len - 1) {
        // Super degen: just single edge, one UTF8 byte:
        this.utf8.addTransition(start, end, startUTF8.byteAt(upto), endUTF8.byteAt(upto));
        return;
      } else {
        lassert(() => startUTF8.len > upto + 1);
        lassert(() => endUTF8.len > upto + 1);
        const n = this.utf8.createState();

        // Single value leading edge
        this.utf8.addTransition(start, n, startUTF8.byteAt(upto)); // type=single

        // Recurse for the rest
        this.build(n, end, startUTF8, endUTF8, 1 + upto);
      }
    } else if (startUTF8.len === endUTF8.len) {
      if (upto === startUTF8.len - 1) {
        this.utf8.addTransition(start, end, startUTF8.byteAt(upto), endUTF8.byteAt(upto)); // type=startend
      } else {
        this.start(start, end, startUTF8, upto, false);
        if (endUTF8.byteAt(upto) - startUTF8.byteAt(upto) > 1) {
          // There is a middle
          this.all(start, end, startUTF8.byteAt(upto) + 1, endUTF8.byteAt(upto) - 1, startUTF8.len - upto - 1);
        }
        this.end(start, end, endUTF8, upto, false);
      }
    } else {
      // start
      this.start(start, end, startUTF8, upto, true);

      // possibly middle, spanning multiple num bytes
      let byteCount = 1 + startUTF8.len - upto;
      const limit = endUTF8.len - upto;
      while (byteCount < limit) {
        // wasteful: we only need first byte, and, we should statically compute this:
        this.tmpUTF8a.set(startCodes[byteCount - 1]!);
        this.tmpUTF8b.set(endCodes[byteCount - 1]!);
        this.all(start, end, this.tmpUTF8a.byteAt(0), this.tmpUTF8b.byteAt(0), this.tmpUTF8a.len - 1);
        byteCount++;
      }

      // end
      this.end(start, end, endUTF8, upto, true);
    }
  }

  private start(start: number, end: number, startUTF8: UTF8Sequence, upto: number, doAll: boolean): void {
    if (upto === startUTF8.len - 1) {
      // Done recursing
      this.utf8.addTransition(start, end, startUTF8.byteAt(upto), startUTF8.byteAt(upto) | MASKS[startUTF8.numBits(upto) - 1]!); // type=start
    } else {
      const n = this.utf8.createState();
      this.utf8.addTransition(start, n, startUTF8.byteAt(upto)); // type=start
      this.start(n, end, startUTF8, 1 + upto, true);
      const endCode = startUTF8.byteAt(upto) | MASKS[startUTF8.numBits(upto) - 1]!;
      if (doAll && startUTF8.byteAt(upto) !== endCode) {
        this.all(start, end, startUTF8.byteAt(upto) + 1, endCode, startUTF8.len - upto - 1);
      }
    }
  }

  private end(start: number, end: number, endUTF8: UTF8Sequence, upto: number, doAll: boolean): void {
    if (upto === endUTF8.len - 1) {
      // Done recursing
      this.utf8.addTransition(start, end, endUTF8.byteAt(upto) & ~MASKS[endUTF8.numBits(upto) - 1]!, endUTF8.byteAt(upto)); // type=end
    } else {
      let startCode: number;
      if (endUTF8.numBits(upto) === 5) {
        // special case -- avoid created unused edges (endUTF8 start is 0xC0/0xC1 are never valid UTF8)
        startCode = 194;
      } else {
        startCode = endUTF8.byteAt(upto) & ~MASKS[endUTF8.numBits(upto) - 1]!;
      }
      if (doAll && endUTF8.byteAt(upto) !== startCode) {
        this.all(start, end, startCode, endUTF8.byteAt(upto) - 1, endUTF8.len - upto - 1);
      }
      const n = this.utf8.createState();
      this.utf8.addTransition(start, n, endUTF8.byteAt(upto)); // type=end
      this.end(n, end, endUTF8, 1 + upto, true);
    }
  }

  private all(start: number, end: number, startCode: number, endCode: number, left: number): void {
    if (left === 0) {
      this.utf8.addTransition(start, end, startCode, endCode); // type=all
    } else {
      const lastN = this.utf8.createState();
      this.utf8.addTransition(start, lastN, startCode, endCode); // type=all
      let ln = lastN;
      while (left > 1) {
        const n = this.utf8.createState();
        this.utf8.addTransition(ln, n, 128, 191); // type=all*
        left--;
        ln = n;
      }
      this.utf8.addTransition(ln, end, 128, 191); // type = all*
    }
  }

  convert(utf32: Automaton): Automaton {
    if (utf32.getNumStates() === 0) {
      return utf32;
    }

    // Note: this is still a DFA, because the input is a DFA first
    const map = new Int32Array(utf32.getNumStates()).fill(-1);
    const pending: number[] = [];
    let utf32State = 0;
    pending.push(utf32State);
    this.utf8 = new AutomatonBuilder();

    let utf8State = this.utf8.createState();

    this.utf8.setAccept(utf8State, utf32.isAccept(utf32State));

    map[utf32State] = utf8State;

    const scratch = new Transition();

    while (pending.length !== 0) {
      utf32State = pending.pop()!;
      utf8State = map[utf32State]!;
      lassert(() => utf8State !== -1);

      const numTransitions = utf32.getNumTransitions(utf32State);
      utf32.initTransition(utf32State, scratch);
      for (let i = 0; i < numTransitions; i++) {
        utf32.getNextTransition(scratch);
        const destUTF32 = scratch.dest;
        let destUTF8 = map[destUTF32]!;
        if (destUTF8 === -1) {
          destUTF8 = this.utf8.createState();
          this.utf8.setAccept(destUTF8, utf32.isAccept(destUTF32));
          map[destUTF32] = destUTF8;
          pending.push(destUTF32);
        }

        // Writes new transitions into pendingTransitions:
        this.convertOneEdge(utf8State, destUTF8, scratch.min, scratch.max);
      }
    }

    return this.utf8.finish();
  }
}
