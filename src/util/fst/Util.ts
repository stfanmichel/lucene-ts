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

// Port of (part of) org.apache.lucene.util.fst.Util (Lucene 5.2.1): the reverse lookup getByOutput (used by the Lucene42
// doc values reader) and toIntsRef/toBytesRef. The rest of Util (shortestPaths, toDot, get/toUTF16...) is not ported.
//
// Deviation: FST<Long> outputs are bigints; output arithmetic is plain bigint arithmetic.

import { lassert } from "../assertions.js";
import type { BytesRef } from "../BytesRef.js";
import { BytesRefBuilder } from "../BytesRefBuilder.js";
import type { IntsRef } from "../IntsRef.js";
import { IntsRefBuilder } from "../IntsRefBuilder.js";
import { FST, FSTArc } from "./FST.js";
import type { FSTBytesReader } from "./FSTBytesReader.js";

/** Static helper methods. */
export class Util {
  private constructor() {}

  /**
   * Reverse lookup (lookup by output instead of by input), in the special case when your FSTs outputs are strictly
   * ascending. This locates the input/output pair where the output is equal to the target, and will return null if that
   * output does not exist. Expert form: reuses BytesReader, initial and scratch Arc, and result (the 2-argument Java
   * overload is getByOutputSimple).
   */
  static getByOutput(
    fst: FST<bigint>,
    targetOutput: bigint,
    in_: FSTBytesReader,
    arc: FSTArc<bigint>,
    scratchArc: FSTArc<bigint>,
    result: IntsRefBuilder,
  ): IntsRef | null {
    let output = arc.output;
    let upto = 0;

    for (;;) {
      if (arc.isFinal()) {
        const finalOutput = output + arc.nextFinalOutput;
        if (finalOutput === targetOutput) {
          result.setLength(upto);
          return result.get();
        } else if (finalOutput > targetOutput) {
          return null;
        }
      }

      if (FST.targetHasArcs(arc)) {
        result.grow(1 + upto);

        fst.readFirstRealTargetArc(arc.target, arc, in_);

        if (arc.bytesPerArc !== 0) {
          let low = 0;
          let high = arc.numArcs - 1;
          let mid = 0;
          let exact = false;
          while (low <= high) {
            mid = (low + high) >>> 1;
            in_.setPosition(arc.posArcsStart);
            in_.skipBytes(arc.bytesPerArc * mid);
            const flags = in_.readByte();
            fst.readLabel(in_);
            let minArcOutput: bigint;
            if ((flags & FST.BIT_ARC_HAS_OUTPUT) !== 0) {
              const arcOutput = fst.outputs.read(in_);
              minArcOutput = output + arcOutput;
            } else {
              minArcOutput = output;
            }
            if (minArcOutput === targetOutput) {
              exact = true;
              break;
            } else if (minArcOutput < targetOutput) {
              low = mid + 1;
            } else {
              high = mid - 1;
            }
          }

          if (high === -1) {
            return null;
          } else if (exact) {
            arc.arcIdx = mid - 1;
          } else {
            arc.arcIdx = low - 2;
          }

          fst.readNextRealArc(arc, in_);
          result.setIntAt(upto++, arc.label);
          output += arc.output;
        } else {
          let prevArc: FSTArc<bigint> | null = null;

          for (;;) {
            // This is the min output we'd hit if we follow this arc:
            const minArcOutput = output + arc.output;

            if (minArcOutput === targetOutput) {
              // Recurse on this arc:
              output = minArcOutput;
              result.setIntAt(upto++, arc.label);
              break;
            } else if (minArcOutput > targetOutput) {
              if (prevArc === null) {
                // Output doesn't exist
                return null;
              } else {
                // Recurse on previous arc:
                arc.copyFrom(prevArc);
                result.setIntAt(upto++, arc.label);
                output += arc.output;
                break;
              }
            } else if (arc.isLast()) {
              // Recurse on this arc:
              output = minArcOutput;
              result.setIntAt(upto++, arc.label);
              break;
            } else {
              // Read next arc in this node:
              prevArc = scratchArc;
              prevArc.copyFrom(arc);
              fst.readNextRealArc(arc, in_);
            }
          }
        }
      } else {
        return null;
      }
    }
  }

  /** Java's getByOutput(FST, long): allocates the reader, arcs and result itself. */
  static getByOutputSimple(fst: FST<bigint>, targetOutput: bigint): IntsRef | null {
    const in_ = fst.getBytesReader();
    const arc = fst.getFirstArc(new FSTArc<bigint>());
    const scratchArc = new FSTArc<bigint>();
    const result = new IntsRefBuilder();
    return Util.getByOutput(fst, targetOutput, in_, arc, scratchArc, result);
  }

  /** Just takes unsigned byte values from the BytesRef and converts into an IntsRef. */
  static toIntsRef(input: BytesRef, scratch: IntsRefBuilder): IntsRef {
    scratch.clear();
    for (let i = 0; i < input.length; i++) {
      scratch.append(input.bytes[i + input.offset]! & 0xff);
    }
    return scratch.get();
  }

  /** Just converts IntsRef to BytesRef; you must ensure the int values fit into a byte. */
  static toBytesRef(input: IntsRef, scratch: BytesRefBuilder): BytesRef {
    scratch.grow(input.length);
    for (let i = 0; i < input.length; i++) {
      const value = input.ints[i + input.offset]!;
      // NOTE: we allow -128 to 255
      lassert(
        () => value >= -128 && value <= 255,
        () => "value " + value + " doesn't fit into byte",
      );
      scratch.setByteAt(i, value);
    }
    scratch.setLength(input.length);
    return scratch.get();
  }
}
