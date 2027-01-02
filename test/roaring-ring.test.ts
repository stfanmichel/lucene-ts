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

// RoaringDocIdSet / NotDocIdSet / FrequencyTrackingRingBuffer: expected values produced by Lucene Java 5.2.1 with the same java.util.Random sequences.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocIdSet } from "../src/search/DocIdSet.js";
import { DocIdSetIterator } from "../src/search/DocIdSetIterator.js";
import { FrequencyTrackingRingBuffer } from "../src/util/FrequencyTrackingRingBuffer.js";
import { NotDocIdSet } from "../src/util/NotDocIdSet.js";
import { RoaringDocIdSet } from "../src/util/RoaringDocIdSet.js";

class JavaRandom {
  private seed: bigint;
  constructor(seed: number) {
    this.seed = (BigInt(seed) ^ 0x5deece66dn) & ((1n << 48n) - 1n);
  }
  next(bits: number): number {
    this.seed = (this.seed * 0x5deece66dn + 0xbn) & ((1n << 48n) - 1n);
    return Number(BigInt.asIntN(32, this.seed >> BigInt(48 - bits)));
  }
  nextInt(bound: number): number {
    let r = this.next(31);
    const m = bound - 1;
    if ((bound & m) === 0) return Number((BigInt(bound) * BigInt(r)) >> 31n);
    for (let u = r; ((u - (r = u % bound) + m) | 0) < 0; u = this.next(31));
    return r;
  }
}

function dump(s: DocIdSet): string {
  let it = s.iterator();
  if (it === null) return "null";
  let n = 0;
  let h = 0n;
  for (let d = it.nextDoc(); d !== DocIdSetIterator.NO_MORE_DOCS; d = it.nextDoc()) {
    n++;
    h = BigInt.asIntN(64, h * 31n + BigInt(d));
  }
  const sb = `${n}/${h} ram=${s.ramBytesUsed()} cost=${it.cost()}`;
  it = s.iterator()!;
  const r = new JavaRandom(7);
  let t = 0;
  let h2 = 0n;
  for (let i = 0; i < 200; i++) {
    t += r.nextInt(5000);
    const d = it.advance(t);
    if (d === DocIdSetIterator.NO_MORE_DOCS) break;
    h2 = BigInt.asIntN(64, h2 * 31n + BigInt(d));
    t = d;
  }
  return sb + ` adv=${h2}`;
}

const expected = [
  "1000/0: card=3 3/9250 ram=96 cost=3 adv=0",
  "1000/1: card=347 347/-7545432065371007588 ram=784 cost=347 adv=0",
  "1000/2: card=994 994/-8291984987690088622 ram=2080 cost=994 adv=0",
  "1000/3: card=1000 1000/-8024092402743952908 ram=2088 cost=1000 adv=0",
  "70000/0: card=140 140/3100172950151851672 ram=400 cost=140 adv=5168222904002207269",
  "70000/1: card=23413 23413/5369732562978746477 ram=11272 cost=23413 adv=138621254559923688",
  "70000/2: card=69289 69289/-3997548230069533691 ram=2064 cost=69289 adv=3537410450615131376",
  "70000/3: card=65536 65536/-857318376874147840 ram=112 cost=65536 adv=5469616358516162211",
  "200000/0: card=399 399/-2994413032500313917 ram=1008 cost=399 adv=8008301422723170341",
  "200000/1: card=66788 66788/4034791010844355038 ram=27144 cost=66788 adv=-8679386146954705536",
  "200000/2: card=197966 197966/-7973505647912320544 ram=10976 cost=197966 adv=-4154140447306307937",
  "200000/3: card=131072 131072/-1193588020230422528 ram=176 cost=131072 adv=7483256234674488129",
  "ring: {1=3, 2=1, 3=1, 4=3, 5=2, 6=1, 7=2, 8=3, 10=2, 11=2} ram=440 f3=1",
  "not: 98/6015890051377158995 ram=120 cost=100 adv=0"
];

test("RoaringDocIdSet / NotDocIdSet / FrequencyTrackingRingBuffer match Lucene Java 5.2.1", () => {
  const got: string[] = [];
  for (const maxDoc of [1000, 70000, 200000]) {
    for (let mode = 0; mode < 4; mode++) {
      const r = new JavaRandom(maxDoc * 10 + mode);
      const b = new RoaringDocIdSet.Builder(maxDoc);
      for (let d = 0; d < maxDoc; d++) {
        const inSet = mode === 0 ? r.nextInt(500) === 0 : mode === 1 ? r.nextInt(3) === 0 : mode === 2 ? r.nextInt(100) !== 0 : (d >>> 16) % 2 === 0;
        if (inSet) b.add(d);
      }
      const s = b.build();
      got.push(`${maxDoc}/${mode}: card=${s.cardinality()} ${dump(s)}`);
    }
  }
  const fb = new FrequencyTrackingRingBuffer(20, -1);
  const r = new JavaRandom(3);
  for (let i = 0; i < 500; i++) fb.add(r.nextInt(12));
  const m = [...fb.asFrequencyMap()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}=${v}`).join(", ");
  got.push(`ring: {${m}} ram=${fb.ramBytesUsed()} f3=${fb.frequency(3)}`);
  const n = new NotDocIdSet(100, new RoaringDocIdSet.Builder(100).add(3).add(50).build());
  got.push("not: " + dump(n));
  assert.deepEqual(got, expected);
});
