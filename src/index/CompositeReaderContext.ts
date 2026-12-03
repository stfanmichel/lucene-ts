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

// Port of org.apache.lucene.index.CompositeReaderContext (Lucene 5.2.1).

import { UnsupportedOperationException } from "../errors.js";
import { lassert } from "../util/assertions.js";
import type { CompositeReader } from "./CompositeReader.js";
import { IndexReaderContext } from "./IndexReaderContext.js";
import type { IndexReader } from "./IndexReader.js";
import { LeafReader } from "./LeafReader.js";
import { LeafReaderContext } from "./LeafReaderContext.js";

/** {@link IndexReaderContext} for {@link CompositeReader} instances. */
export class CompositeReaderContext extends IndexReaderContext {
  private readonly children_: readonly IndexReaderContext[];
  private readonly leaves_: readonly LeafReaderContext[] | null;
  private readonly reader_: CompositeReader;

  /** @internal package-private in Java */
  static create(reader: CompositeReader): CompositeReaderContext {
    return new Builder(reader).build();
  }

  /**
   * @internal package-private in Java. Overloads (parent, reader, ordInParent, docbaseInParent, children[, leaves]) /
   * (reader, children, leaves).
   */
  constructor(parent: CompositeReaderContext | null, reader: CompositeReader, ordInParent: number, docbaseInParent: number, children: IndexReaderContext[], leaves?: LeafReaderContext[] | null);
  constructor(reader: CompositeReader, children: IndexReaderContext[], leaves: LeafReaderContext[]);
  constructor(
    a: CompositeReaderContext | CompositeReader | null,
    b: CompositeReader | IndexReaderContext[],
    c?: number | LeafReaderContext[],
    d?: number,
    e?: IndexReaderContext[],
    f?: LeafReaderContext[] | null,
  ) {
    if (Array.isArray(b)) {
      // (reader, children, leaves)
      super(null, 0, 0);
      this.reader_ = a as CompositeReader;
      this.children_ = b;
      this.leaves_ = c as LeafReaderContext[];
    } else {
      super(a as CompositeReaderContext | null, c as number, d!);
      this.reader_ = b;
      this.children_ = e!;
      this.leaves_ = f === undefined ? null : f;
    }
  }

  leaves(): readonly LeafReaderContext[] {
    if (!this.isTopLevel) throw new UnsupportedOperationException("This is not a top-level context.");
    lassert(() => this.leaves_ !== null);
    return this.leaves_!;
  }

  children(): readonly IndexReaderContext[] {
    return this.children_;
  }

  reader(): CompositeReader {
    return this.reader_;
  }
}

class Builder {
  private readonly reader: CompositeReader;
  private readonly leaves: LeafReaderContext[] = [];
  private leafDocBase = 0;

  constructor(reader: CompositeReader) {
    this.reader = reader;
  }

  build(): CompositeReaderContext {
    return this.build_(null, this.reader, 0, 0) as CompositeReaderContext;
  }

  private build_(parent: CompositeReaderContext | null, reader: IndexReader, ord: number, docBase: number): IndexReaderContext {
    if (reader instanceof LeafReader) {
      const atomic = new LeafReaderContext(parent, reader, ord, docBase, this.leaves.length, this.leafDocBase);
      this.leaves.push(atomic);
      this.leafDocBase += reader.maxDoc();
      return atomic;
    } else {
      const cr = reader as CompositeReader;
      const sequentialSubReaders = cr.getSequentialSubReaders();
      const children: IndexReaderContext[] = new Array<IndexReaderContext>(sequentialSubReaders.length);
      let newParent: CompositeReaderContext;
      if (parent === null) {
        newParent = new CompositeReaderContext(cr, children, this.leaves);
      } else {
        newParent = new CompositeReaderContext(parent, cr, ord, docBase, children);
      }
      let newDocBase = 0;
      for (let i = 0, c = sequentialSubReaders.length; i < c; i++) {
        const r = sequentialSubReaders[i];
        children[i] = this.build_(newParent, r, i, newDocBase);
        newDocBase += r.maxDoc();
      }
      lassert(() => newDocBase === cr.maxDoc());
      return newParent;
    }
  }
}
