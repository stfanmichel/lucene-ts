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

// SearcherManager / SearcherLifetimeManager / ReferenceManager behaviour on the fixture indexes (read-only, no writer).
import { test } from "node:test";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { DirectoryReader } from "../src/index/DirectoryReader.js";
import { MatchAllDocsQuery } from "../src/search/MatchAllDocsQuery.js";
import { SearcherManager } from "../src/search/SearcherManager.js";
import { SearcherFactory } from "../src/search/SearcherFactory.js";
import { SearcherLifetimeManager, PruneByAge } from "../src/search/SearcherLifetimeManager.js";
import { AlreadyClosedException } from "../src/store/AlreadyClosedException.js";
import type { RefreshListener } from "../src/search/ReferenceManager.js";

const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));

for (const name of ["dv-cfs", "dvupdates.4.8.0"]) {
  test("SearcherManager on " + name, () => {
    const dir = FSDirectory.open(root + name);
    const mgr = new SearcherManager(dir, new SearcherFactory());
    const events: string[] = [];
    const l: RefreshListener = { beforeRefresh: () => events.push("before"), afterRefresh: (d) => events.push("after:" + d) };
    mgr.addListener(l);
    const s = mgr.acquire();
    const n = s.count(new MatchAllDocsQuery());
    assert.equal(n, s.getIndexReader().numDocs());
    assert.equal(mgr.isSearcherCurrent(), true);
    assert.equal(mgr.maybeRefresh(), true);
    mgr.maybeRefreshBlocking();
    assert.deepEqual(events, ["before", "after:false", "before", "after:false"]);
    mgr.removeListener(l);
    assert.equal(mgr.acquire(), s); // unchanged index: same searcher
    mgr.release(s);
    mgr.release(s);
    mgr.close();
    assert.throws(() => mgr.acquire(), AlreadyClosedException);
    assert.throws(() => mgr.maybeRefresh(), AlreadyClosedException);
    mgr.close(); // idempotent
    dir.close();
  });
}

test("SearcherManager over a DirectoryReader + SearcherLifetimeManager", () => {
  const dir = FSDirectory.open(root + "dv-cfs");
  const reader = DirectoryReader.open(dir);
  const mgr = new SearcherManager(reader, null);
  const slm = new SearcherLifetimeManager();
  const s = mgr.acquire();
  const v = slm.record(s);
  assert.equal(slm.record(s), v);
  mgr.release(s);
  const again = slm.acquire(v);
  assert.equal(again, s);
  slm.release(again!);
  assert.equal(slm.acquire(v + 12345), null);
  assert.throws(() => new PruneByAge(-1));
  slm.prune(new PruneByAge(1000));
  assert.ok(slm.acquire(v) !== null);
  slm.release(s);
  slm.close();
  assert.throws(() => slm.acquire(v), AlreadyClosedException);
  mgr.close();
  assert.equal(reader.getRefCount(), 0);
  dir.close();
});
