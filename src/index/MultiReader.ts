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

// Port of org.apache.lucene.index.MultiReader (Lucene 5.2.1).
// Deviation: the varargs and (array, closeSubReaders) constructors are merged: new MultiReader(subReaders[, closeSubReaders = true]).

import { IOException } from "../errors.js";
import { BaseCompositeReader } from "./BaseCompositeReader.js";
import type { IndexReader } from "./IndexReader.js";

/**
 * A {@link CompositeReader} which reads multiple indexes, appending their content. It can be used to create a view on
 * several sub-readers (like {@link DirectoryReader}) and execute searches on it.
 * <p>For efficiency, in this API documents are often referred to via <i>document numbers</i>, non-negative integers
 * which each name a unique document in the index.</p>
 */
export class MultiReader extends BaseCompositeReader<IndexReader> {
  private readonly closeSubReaders: boolean;

  /**
   * <p>Construct a MultiReader aggregating the named set of (sub)readers.</p>
   * @param subReaders set of (sub)readers
   * @param closeSubReaders indicates whether the subreaders should be closed when this MultiReader is closed
   */
  constructor(subReaders: IndexReader[], closeSubReaders: boolean = true) {
    super(subReaders.slice());
    this.closeSubReaders = closeSubReaders;
    if (!closeSubReaders) {
      for (let i = 0; i < subReaders.length; i++) {
        subReaders[i].incRef();
      }
    }
  }

  protected doClose(): void {
    let ioe: IOException | null = null;
    for (const r of this.getSequentialSubReaders()) {
      try {
        if (this.closeSubReaders) {
          r.close();
        } else {
          r.decRef();
        }
      } catch (e) {
        if (!(e instanceof IOException)) throw e;
        if (ioe === null) ioe = e;
      }
    }
    // throw the first exception
    if (ioe !== null) throw ioe;
  }
}
