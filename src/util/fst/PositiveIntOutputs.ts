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

// Port of org.apache.lucene.util.fst.PositiveIntOutputs (Lucene 5.2.1).
//
// Deviation: Java's Long outputs are bigints; NO_OUTPUT is 0n (value comparison replaces the Java identity comparison,
// which is equivalent because 0 is only ever represented by the NO_OUTPUT singleton).

import type { DataInput } from "../../store/DataInput.js";
import type { DataOutput } from "../../store/DataOutput.js";
import { lassert } from "../assertions.js";
import { RamUsageEstimator } from "../RamUsageEstimator.js";
import { Outputs } from "./Outputs.js";

/**
 * An FST {@link Outputs} implementation where each output is a non-negative long value.
 *
 * @lucene.experimental
 */
export class PositiveIntOutputs extends Outputs<bigint> {
  private static readonly NO_OUTPUT = 0n;
  private static readonly singleton = new PositiveIntOutputs();

  private constructor() {
    super();
  }

  static getSingleton(): PositiveIntOutputs {
    return PositiveIntOutputs.singleton;
  }

  common(output1: bigint, output2: bigint): bigint {
    lassert(() => this.valid(output1));
    lassert(() => this.valid(output2));
    if (output1 === PositiveIntOutputs.NO_OUTPUT || output2 === PositiveIntOutputs.NO_OUTPUT) {
      return PositiveIntOutputs.NO_OUTPUT;
    } else {
      lassert(() => output1 > 0n);
      lassert(() => output2 > 0n);
      return output1 < output2 ? output1 : output2;
    }
  }

  subtract(output: bigint, inc: bigint): bigint {
    lassert(() => this.valid(output));
    lassert(() => this.valid(inc));
    lassert(() => output >= inc);

    if (inc === PositiveIntOutputs.NO_OUTPUT) {
      return output;
    } else if (output === inc) {
      return PositiveIntOutputs.NO_OUTPUT;
    } else {
      return output - inc;
    }
  }

  add(prefix: bigint, output: bigint): bigint {
    lassert(() => this.valid(prefix));
    lassert(() => this.valid(output));
    if (prefix === PositiveIntOutputs.NO_OUTPUT) {
      return output;
    } else if (output === PositiveIntOutputs.NO_OUTPUT) {
      return prefix;
    } else {
      return BigInt.asIntN(64, prefix + output);
    }
  }

  write(output: bigint, out: DataOutput): void {
    lassert(() => this.valid(output));
    out.writeVLong(output);
  }

  read(input: DataInput): bigint {
    const v = input.readVLong();
    if (v === 0n) {
      return PositiveIntOutputs.NO_OUTPUT;
    } else {
      return v;
    }
  }

  private valid(o: bigint): boolean {
    lassert(() => o !== null && o !== undefined);
    lassert(
      () => o === PositiveIntOutputs.NO_OUTPUT || o > 0n,
      () => "o=" + o,
    );
    return true;
  }

  getNoOutput(): bigint {
    return PositiveIntOutputs.NO_OUTPUT;
  }

  outputToString(output: bigint): string {
    return output.toString();
  }

  override toString(): string {
    return "PositiveIntOutputs";
  }

  ramBytesUsed(output: bigint): number {
    return RamUsageEstimator.sizeOfLong(output);
  }
}
