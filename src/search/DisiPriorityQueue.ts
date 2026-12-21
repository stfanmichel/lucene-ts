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

// Port of org.apache.lucene.search.DisiPriorityQueue (Lucene 5.2.1).

import type { DocIdSetIterator } from "./DocIdSetIterator.js";
import type { DisiWrapper } from "./DisiWrapper.js";

/** A priority queue of DocIdSetIterators that orders by current doc ID. This specialization is needed over {@link PriorityQueue} because the pluggable comparison function makes the rebalancing quite slow. */
export class DisiPriorityQueue<Iter extends DocIdSetIterator> implements Iterable<DisiWrapper<Iter>> {
  static leftNode(node: number): number {
    return ((node + 1) << 1) - 1;
  }

  static rightNode(leftNode: number): number {
    return leftNode + 1;
  }

  static parentNode(node: number): number {
    return ((node + 1) >>> 1) - 1;
  }

  private readonly heap: Array<DisiWrapper<Iter>>;
  private size_: number;

  constructor(maxSize: number) {
    this.heap = new Array<DisiWrapper<Iter>>(maxSize);
    this.size_ = 0;
  }

  size(): number {
    return this.size_;
  }

  top(): DisiWrapper<Iter> {
    return this.heap[0]!;
  }

  /** Get the list of scorers which are on the current doc. */
  topList(): DisiWrapper<Iter> {
    const heap = this.heap;
    const size = this.size_;
    let list = heap[0]!;
    list.next = null;
    if (size >= 3) {
      list = this.topListRec(list, heap, size, 1);
      list = this.topListRec(list, heap, size, 2);
    } else if (size === 2 && heap[1]!.doc === list.doc) {
      list = this.prepend(heap[1]!, list);
    }
    return list;
  }

  // prepend w1 (iterator) to w2 (list)
  private prepend(w1: DisiWrapper<Iter>, w2: DisiWrapper<Iter>): DisiWrapper<Iter> {
    w1.next = w2;
    return w1;
  }

  private topListRec(list: DisiWrapper<Iter>, heap: Array<DisiWrapper<Iter>>, size: number, i: number): DisiWrapper<Iter> {
    const w = heap[i]!;
    if (w.doc === list.doc) {
      list = this.prepend(w, list);
      const left = DisiPriorityQueue.leftNode(i);
      const right = left + 1;
      if (right < size) {
        list = this.topListRec(list, heap, size, left);
        list = this.topListRec(list, heap, size, right);
      } else if (left < size && heap[left]!.doc === list.doc) {
        list = this.prepend(heap[left]!, list);
      }
    }
    return list;
  }

  add(entry: DisiWrapper<Iter>): DisiWrapper<Iter> {
    const heap = this.heap;
    const size = this.size_;
    heap[size] = entry;
    this.upHeap(size);
    this.size_ = size + 1;
    return heap[0]!;
  }

  pop(): DisiWrapper<Iter> {
    const heap = this.heap;
    const result = heap[0]!;
    const i = --this.size_;
    heap[0] = heap[i]!;
    (heap as Array<DisiWrapper<Iter> | undefined>)[i] = undefined;
    this.downHeap(i);
    return result;
  }

  updateTop(): DisiWrapper<Iter>;
  updateTop(topReplacement: DisiWrapper<Iter>): DisiWrapper<Iter>;
  updateTop(topReplacement?: DisiWrapper<Iter>): DisiWrapper<Iter> {
    if (topReplacement !== undefined) {
      this.heap[0] = topReplacement;
    }
    this.downHeap(this.size_);
    return this.heap[0]!;
  }

  /** @internal package-private in Java */
  upHeap(i: number): void {
    const node = this.heap[i]!;
    const nodeDoc = node.doc;
    let j = DisiPriorityQueue.parentNode(i);
    while (j >= 0 && nodeDoc < this.heap[j]!.doc) {
      this.heap[i] = this.heap[j]!;
      i = j;
      j = DisiPriorityQueue.parentNode(j);
    }
    this.heap[i] = node;
  }

  /** @internal package-private in Java */
  downHeap(size: number): void {
    const heap = this.heap;
    let i = 0;
    const node = heap[0]!;
    let j = DisiPriorityQueue.leftNode(i);
    if (j < size) {
      let k = DisiPriorityQueue.rightNode(j);
      if (k < size && heap[k]!.doc < heap[j]!.doc) {
        j = k;
      }
      if (heap[j]!.doc < node.doc) {
        do {
          heap[i] = heap[j]!;
          i = j;
          j = DisiPriorityQueue.leftNode(i);
          k = DisiPriorityQueue.rightNode(j);
          if (k < size && heap[k]!.doc < heap[j]!.doc) {
            j = k;
          }
        } while (j < size && heap[j]!.doc < node.doc);
        heap[i] = node;
      }
    }
  }

  [Symbol.iterator](): Iterator<DisiWrapper<Iter>> {
    return this.heap.slice(0, this.size_).values();
  }
}
