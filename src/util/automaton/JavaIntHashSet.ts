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

// Emulation of the *iteration order* of java.util.HashSet<Integer> (needed by MinimizationOperations, whose
// result numbering depends on it). HashMap buckets are indexed by (h ^ h>>>16) & (cap-1) (h = the int value); the
// table starts at 16 slots and doubles when size > 0.75*cap (never shrinks); within a bucket, elements keep insertion order
// (resizes preserve relative order). Treeified bins (>= 8 collisions) are not emulated.

export class JavaIntHashSet {
  private readonly items = new Set<number>(); // JS Set keeps insertion order
  private cap = 16;
  private threshold = 12;

  add(v: number): boolean {
    if (this.items.has(v)) return false;
    this.items.add(v);
    if (this.items.size > this.threshold) {
      this.cap *= 2;
      this.threshold = Math.floor(this.cap * 0.75);
    }
    return true;
  }

  remove(v: number): boolean {
    return this.items.delete(v);
  }

  has(v: number): boolean {
    return this.items.has(v);
  }

  size(): number {
    return this.items.size;
  }

  /** elements in HashSet iteration order */
  toArray(): number[] {
    const mask = this.cap - 1;
    const arr = [...this.items];
    const idx = arr.map((v, i) => ({ v, i, b: (v ^ (v >>> 16)) & mask }));
    idx.sort((x, y) => x.b - y.b || x.i - y.i);
    return idx.map((x) => x.v);
  }
}
