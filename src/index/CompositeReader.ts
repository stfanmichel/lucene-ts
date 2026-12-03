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

// Port of org.apache.lucene.index.CompositeReader (Lucene 5.2.1).
// Deviation: toString uses the constructor name (walking up past anonymous classes is not needed).

import { CompositeReaderContext } from "./CompositeReaderContext.js";
import { IndexReader } from "./IndexReader.js";
import { lassert } from "../util/assertions.js";

/**
 * Instances of this reader type can only be used to get stored fields from the underlying LeafReaders, but it is not
 * possible to directly retrieve postings. To do that, get the {@link LeafReaderContext} for all sub-readers via
 * {@link leaves}.
 */
export abstract class CompositeReader extends IndexReader {
  private readerContext: CompositeReaderContext | null = null; // lazy init

  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {
    super();
  }

  override toString(): string {
    let buffer = this.constructor.name;
    buffer += "(";
    const subReaders = this.getSequentialSubReaders();
    lassert(() => subReaders !== null);
    if (subReaders.length > 0) {
      buffer += String(subReaders[0]);
      for (let i = 1, c = subReaders.length; i < c; ++i) {
        buffer += " " + String(subReaders[i]);
      }
    }
    buffer += ")";
    return buffer;
  }

  /**
   * Expert: returns the current sub-readers. This method returns an in-order list of sub readers. Use
   * {@link leaves} to get the leaf contexts.
   * @internal protected in Java
   */
  abstract getSequentialSubReaders(): readonly IndexReader[];

  getContext(): CompositeReaderContext {
    this.ensureOpen();
    // lazy init without thread safety for perf reasons: Building the readerContext twice does not hurt!
    if (this.readerContext === null) {
      lassert(() => this.getSequentialSubReaders() !== null);
      this.readerContext = CompositeReaderContext.create(this);
    }
    return this.readerContext;
  }
}
