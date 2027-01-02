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

// Port of org.apache.lucene.util.FrequencyTrackingRingBuffer (Lucene 5.2.1).
// BASE_RAM_BYTES_USED (64-bit JVM, compressed oops): FrequencyTrackingRingBuffer 12 + 4*4 -> 32; IntBag 12 + 3*4 -> 24.

import { IllegalArgumentException } from "../errors.js";
import type { Accountable } from "./Accountable.js";
import { RamUsageEstimator } from "./RamUsageEstimator.js";
import { lassert } from "./assertions.js";

const BASE_RAM_BYTES_USED = RamUsageEstimator.alignObjectSize(12 + 4 * 4);
const INTBAG_BASE_RAM_BYTES_USED = RamUsageEstimator.alignObjectSize(12 + 3 * 4);

/** A {@link FrequencyTrackingRingBuffer} tracks the frequency of the last N added items in a ring buffer. */
export class FrequencyTrackingRingBuffer implements Accountable {
  private readonly maxSize: number;
  private readonly buffer: Int32Array;
  private position: number;
  private readonly frequencies: IntBag;

  /** Create a new ring buffer that will contain at most <code>maxSize</code> items. Every item that is not used will be assumed to be equal to <code>sentinel</code>. */
  constructor(maxSize: number, sentinel: number) {
    if (maxSize < 2) {
      throw new IllegalArgumentException("maxSize must be at least 2");
    }
    this.maxSize = maxSize;
    this.buffer = new Int32Array(maxSize);
    this.position = 0;
    this.frequencies = new IntBag(maxSize);
    this.buffer.fill(sentinel);
    for (let i = 0; i < maxSize; ++i) {
      this.frequencies.add(sentinel);
    }
    lassert(() => this.frequencies.frequency(sentinel) === maxSize);
  }

  ramBytesUsed(): number {
    return BASE_RAM_BYTES_USED + this.frequencies.ramBytesUsed() + RamUsageEstimator.sizeOf(this.buffer);
  }

  getChildResources(): readonly Accountable[] {
    return [];
  }

  /** Add a new item to this ring buffer, potentially removing the oldest entry from this buffer if it is already full. */
  add(i: number): void {
    // remove the previous value
    const removed = this.buffer[this.position]!;
    const removedFromBag = this.frequencies.remove(removed);
    lassert(() => removedFromBag);

    // add the new value
    this.buffer[this.position] = i;
    this.frequencies.add(i);

    // increment the position
    this.position += 1;
    if (this.position === this.maxSize) {
      this.position = 0;
    }
  }

  /** Returns the frequency of the provided key in the ring buffer. */
  frequency(key: number): number {
    return this.frequencies.frequency(key);
  }

  /** @internal pkg-private for testing */
  asFrequencyMap(): Map<number, number> {
    return this.frequencies.asMap();
  }
}

class IntBag implements Accountable {
  private readonly keys: Int32Array;
  private readonly freqs: Int32Array;
  private readonly mask: number;

  constructor(maxSize: number) {
    // load factor of 2/3
    let capacity = Math.max(2, Math.trunc((maxSize * 3) / 2));
    // round up to the next power of two
    capacity = (1 << (31 - Math.clz32(capacity - 1))) << 1;
    lassert(() => capacity > maxSize);
    this.keys = new Int32Array(capacity);
    this.freqs = new Int32Array(capacity);
    this.mask = capacity - 1;
  }

  ramBytesUsed(): number {
    return INTBAG_BASE_RAM_BYTES_USED + RamUsageEstimator.sizeOf(this.keys) + RamUsageEstimator.sizeOf(this.freqs);
  }

  getChildResources(): readonly Accountable[] {
    return [];
  }

  /** Return the frequency of the give key in the bag. */
  frequency(key: number): number {
    for (let slot = key & this.mask; ; slot = (slot + 1) & this.mask) {
      if (this.keys[slot] === key) {
        return this.freqs[slot]!;
      } else if (this.freqs[slot] === 0) {
        return 0;
      }
    }
  }

  /** Increment the frequency of the given key by 1 and return its new frequency. */
  add(key: number): number {
    for (let slot = key & this.mask; ; slot = (slot + 1) & this.mask) {
      if (this.freqs[slot] === 0) {
        // set the key for the first time
        this.keys[slot] = key;
        return (this.freqs[slot] = 1);
      } else if (this.keys[slot] === key) {
        return ++this.freqs[slot]!;
      }
    }
  }

  /** Decrement the frequency of the given key by one, or do nothing if the key is not present in the bag. Returns true iff the key was contained in the bag. */
  remove(key: number): boolean {
    for (let slot = key & this.mask; ; slot = (slot + 1) & this.mask) {
      if (this.freqs[slot] === 0) {
        // no such key in the bag
        return false;
      } else if (this.keys[slot] === key) {
        const newFreq = --this.freqs[slot]!;
        if (newFreq === 0) {
          // removed
          this.relocateAdjacentKeys(slot);
        }
        return true;
      }
    }
  }

  private relocateAdjacentKeys(freeSlot: number): void {
    for (let slot = (freeSlot + 1) & this.mask; ; slot = (slot + 1) & this.mask) {
      const freq = this.freqs[slot]!;
      if (freq === 0) {
        // end of the collision chain, we're done
        break;
      }
      const key = this.keys[slot]!;
      // the slot where <code>key</code> should be if there were no collisions
      const expectedSlot = key & this.mask;
      // if the free slot is between the expected slot and the slot where the key is, then we can relocate there
      if (IntBag.between(expectedSlot, slot, freeSlot)) {
        this.keys[freeSlot] = key;
        this.freqs[freeSlot] = freq;
        // slot is the new free slot
        this.freqs[slot] = 0;
        freeSlot = slot;
      }
    }
  }

  /** Given a chain of occupied slots between <code>chainStart</code> and <code>chainEnd</code>, return whether <code>slot</code> is between the start and end of the chain. */
  private static between(chainStart: number, chainEnd: number, slot: number): boolean {
    if (chainStart <= chainEnd) {
      return chainStart <= slot && slot <= chainEnd;
    } else {
      // the chain is across the end of the array
      return slot >= chainStart || slot <= chainEnd;
    }
  }

  asMap(): Map<number, number> {
    const map = new Map<number, number>();
    for (let i = 0; i < this.keys.length; ++i) {
      if (this.freqs[i]! > 0) {
        map.set(this.keys[i]!, this.freqs[i]!);
      }
    }
    return map;
  }
}
