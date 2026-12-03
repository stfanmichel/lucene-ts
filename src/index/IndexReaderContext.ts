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

// Port of org.apache.lucene.index.IndexReaderContext (Lucene 5.2.1).

import type { CompositeReaderContext } from "./CompositeReaderContext.js";
import type { IndexReader } from "./IndexReader.js";
import type { LeafReaderContext } from "./LeafReaderContext.js";

/**
 * A struct like class that represents a hierarchical relationship between {@link IndexReader} instances.
 */
export abstract class IndexReaderContext {
  /** The reader context for this reader's immediate parent, or null if none */
  readonly parent: CompositeReaderContext | null;
  /** <code>true</code> if this context struct represents the top level reader within the hierarchical context */
  readonly isTopLevel: boolean;
  /** the doc base for this reader in the parent, <tt>0</tt> if parent is null */
  readonly docBaseInParent: number;
  /** the ord for this reader in the parent, <tt>0</tt> if parent is null */
  readonly ordInParent: number;

  /** @internal package-private in Java */
  constructor(parent: CompositeReaderContext | null, ordInParent: number, docBaseInParent: number) {
    this.parent = parent;
    this.docBaseInParent = docBaseInParent;
    this.ordInParent = ordInParent;
    this.isTopLevel = parent === null;
  }

  /** Returns the {@link IndexReader}, this context represents. */
  abstract reader(): IndexReader;

  /**
   * Returns the context's leaves if this context is a top-level context. For convenience, if this is an
   * {@link LeafReaderContext} this returns itself as the only leaf.
   * <p>Note: this is convenience method since leaves can always be obtained by walking the context tree using
   * {@link children}.
   * @throws UnsupportedOperationException if this is not a top-level context.
   */
  abstract leaves(): readonly LeafReaderContext[];

  /** Returns the context's children iff this context is a composite context otherwise <code>null</code>. */
  abstract children(): readonly IndexReaderContext[] | null;
}
