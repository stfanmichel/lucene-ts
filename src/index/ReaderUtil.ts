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

// Port of org.apache.lucene.index.ReaderUtil (Lucene 5.2.1).

import type { IndexReaderContext } from "./IndexReaderContext.js";
import type { LeafReaderContext } from "./LeafReaderContext.js";

/** Common util methods for dealing with {@link IndexReader}s and {@link IndexReaderContext}s. @lucene.internal */
export class ReaderUtil {
  private constructor() {} // no instance

  /** Walks up the reader tree and return the given context's top level reader context, or in other words the reader tree's root context. */
  static getTopLevelContext(context: IndexReaderContext): IndexReaderContext {
    while (context.parent !== null) {
      context = context.parent;
    }
    return context;
  }

  /**
   * Returns index of the searcher/reader for document <code>n</code> in the array used to construct this searcher/reader.
   * Overloads: (n, docStarts: Int32Array|number[]) and (n, leaves).
   */
  static subIndex(n: number, docStarts: ArrayLike<number>): number;
  static subIndex(n: number, leaves: readonly LeafReaderContext[]): number;
  static subIndex(n: number, arr: ArrayLike<number> | readonly LeafReaderContext[]): number {
    const size = arr.length;
    const valueAt = (i: number): number => {
      const v = (arr as ArrayLike<number | LeafReaderContext>)[i];
      return typeof v === "number" ? v : v.docBase;
    };
    let lo = 0; // search starts array
    let hi = size - 1; // for first element less than n, return its index
    while (hi >= lo) {
      let mid = (lo + hi) >>> 1;
      const midValue = valueAt(mid);
      if (n < midValue) hi = mid - 1;
      else if (n > midValue) lo = mid + 1;
      else {
        // found a match
        while (mid + 1 < size && valueAt(mid + 1) === midValue) {
          mid++; // scan to last match
        }
        return mid;
      }
    }
    return hi;
  }
}
