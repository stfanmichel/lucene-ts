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

// Port of org.apache.lucene.search.BitsFilteredDocIdSet (Lucene 5.2.1).

import { NullPointerException } from "../errors.js";
import type { Bits } from "../util/Bits.js";
import type { DocIdSet } from "./DocIdSet.js";
import { FilteredDocIdSet } from "./FilteredDocIdSet.js";

/** This implementation supplies a filtered DocIdSet, that excludes all docids which are not in a Bits instance. */
export class BitsFilteredDocIdSet extends FilteredDocIdSet {
  private readonly acceptDocs: Bits;

  /** Convenience wrapper method: If acceptDocs is null it returns the original set without wrapping. */
  static wrap(set: DocIdSet | null, acceptDocs: Bits | null): DocIdSet | null {
    return set === null || acceptDocs === null ? set : new BitsFilteredDocIdSet(set, acceptDocs);
  }

  /** Constructor. */
  constructor(innerSet: DocIdSet, acceptDocs: Bits) {
    super(innerSet);
    if (acceptDocs === null || acceptDocs === undefined) throw new NullPointerException("Bits must not be null");
    this.acceptDocs = acceptDocs;
  }

  protected match(docid: number): boolean {
    return this.acceptDocs.get(docid);
  }
}
