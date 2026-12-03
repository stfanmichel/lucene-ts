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

// Port of org.apache.lucene.index.LeafReaderContext (Lucene 5.2.1).

import { UnsupportedOperationException } from "../errors.js";
import { lassert } from "../util/assertions.js";
import type { CompositeReaderContext } from "./CompositeReaderContext.js";
import { IndexReaderContext } from "./IndexReaderContext.js";
import type { LeafReader } from "./LeafReader.js";

/** {@link IndexReaderContext} for {@link LeafReader} instances. */
export class LeafReaderContext extends IndexReaderContext {
  /** The reader's ord in the top-level's leaves array */
  readonly ord: number;
  /** The reader's absolute doc base */
  readonly docBase: number;

  private readonly reader_: LeafReader;
  private readonly leaves_: readonly LeafReaderContext[] | null;

  /** @internal package-private in Java. Overloads (parent, reader, ord, docBase, leafOrd, leafDocBase) / (leafReader). */
  constructor(parent: CompositeReaderContext | null, reader: LeafReader, ord: number, docBase: number, leafOrd: number, leafDocBase: number);
  constructor(leafReader: LeafReader);
  constructor(a: CompositeReaderContext | null | LeafReader, reader?: LeafReader, ord?: number, docBase?: number, leafOrd?: number, leafDocBase?: number) {
    if (reader === undefined) {
      super(null, 0, 0);
      this.ord = 0;
      this.docBase = 0;
      this.reader_ = a as LeafReader;
    } else {
      super(a as CompositeReaderContext | null, ord!, docBase!);
      this.ord = leafOrd!;
      this.docBase = leafDocBase!;
      this.reader_ = reader;
    }
    this.leaves_ = this.isTopLevel ? [this] : null;
  }

  leaves(): readonly LeafReaderContext[] {
    if (!this.isTopLevel) {
      throw new UnsupportedOperationException("This is not a top-level context.");
    }
    lassert(() => this.leaves_ !== null);
    return this.leaves_!;
  }

  children(): null {
    return null;
  }

  reader(): LeafReader {
    return this.reader_;
  }

  override toString(): string {
    return "LeafReaderContext(" + this.reader_ + " docBase=" + this.docBase + " ord=" + this.ord + ")";
  }
}
