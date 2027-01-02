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

// Port of org.apache.lucene.search.SearcherManager (Lucene 5.2.1).
// Deviation: the IndexWriter constructor (near-real-time reader) is not ported (index writing is deferred);
// the constructors are SearcherManager(Directory | DirectoryReader, SearcherFactory | null).

import { IllegalStateException } from "../errors.js";
import { DirectoryReader } from "../index/DirectoryReader.js";
import type { IndexReader } from "../index/IndexReader.js";
import type { Directory } from "../store/Directory.js";
import { IndexSearcher } from "./IndexSearcher.js";
import { ReferenceManager } from "./ReferenceManager.js";
import { SearcherFactory } from "./SearcherFactory.js";

/** Utility class to safely share {@link IndexSearcher} instances across multiple threads, while periodically reopening. */
export class SearcherManager extends ReferenceManager<IndexSearcher> {
  private readonly searcherFactory: SearcherFactory;

  /** Creates and returns a new SearcherManager from the given {@link Directory} or {@link DirectoryReader}. */
  constructor(dirOrReader: Directory | DirectoryReader, searcherFactory: SearcherFactory | null = null) {
    super();
    if (searcherFactory === null) {
      searcherFactory = new SearcherFactory();
    }
    this.searcherFactory = searcherFactory;
    const reader = dirOrReader instanceof DirectoryReader ? dirOrReader : DirectoryReader.open(dirOrReader);
    this.current = SearcherManager.getSearcher(searcherFactory, reader, null);
  }

  protected decRef(reference: IndexSearcher): void {
    reference.getIndexReader().decRef();
  }

  protected refreshIfNeeded(referenceToRefresh: IndexSearcher): IndexSearcher | null {
    const r = referenceToRefresh.getIndexReader();
    const newReader = DirectoryReader.openIfChanged(r as DirectoryReader);
    if (newReader === null) {
      return null;
    } else {
      return SearcherManager.getSearcher(this.searcherFactory, newReader, r);
    }
  }

  protected tryIncRef(reference: IndexSearcher): boolean {
    return reference.getIndexReader().tryIncRef();
  }

  protected getRefCount(reference: IndexSearcher): number {
    return reference.getIndexReader().getRefCount();
  }

  /** Returns true if no changes have occurred since this searcher (ie, reader) was opened, otherwise false. */
  isSearcherCurrent(): boolean {
    const searcher = this.acquire();
    try {
      const r = searcher.getIndexReader();
      return (r as DirectoryReader).isCurrent();
    } finally {
      this.release(searcher);
    }
  }

  /** Expert: creates a searcher from the provided {@link IndexReader} using the provided {@link SearcherFactory}. */
  static getSearcher(searcherFactory: SearcherFactory, reader: IndexReader, previousReader: IndexReader | null): IndexSearcher {
    let success = false;
    let searcher: IndexSearcher;
    try {
      searcher = searcherFactory.newSearcher(reader, previousReader);
      if (searcher.getIndexReader() !== reader) {
        throw new IllegalStateException(
          "SearcherFactory must wrap exactly the provided reader (got " + searcher.getIndexReader() + " but expected " + reader + ")",
        );
      }
      success = true;
    } finally {
      if (!success) {
        reader.decRef();
      }
    }
    return searcher;
  }
}
