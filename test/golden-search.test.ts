/**
 * Differential tests for the search layer (IndexSearcher / TermQuery / MatchAllDocsQuery / TopScoreDocCollector /
 * DefaultSimilarity / BM25Similarity / Explanation) on every fixture index.
 * test/golden/search.json was produced by the ORIGINAL Lucene 5.2.1 (tools/golden/.../GoldenSearch.java).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { searchDump } from "./search-dump-lib.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/search.json", import.meta.url), "utf8"));
const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));

for (const name of Object.keys(golden)) {
  test("search vs Java: " + name, () => {
    const want = golden[name];
    assert.ok(!("error" in want), "Java failed on " + name + ": " + want.error);
    const dir = FSDirectory.open(root + name);
    try {
      const got = searchDump(dir);
      const bad: string[] = [];
      for (const sim of new Set([...Object.keys(want), ...Object.keys(got)])) {
        const w = want[sim] ?? {};
        const g = got[sim] ?? {};
        for (const k of new Set([...Object.keys(w), ...Object.keys(g)])) {
          if (w[k] !== g[k]) bad.push(sim + " | " + k + "\n  java: " + w[k] + "\n  ts:   " + g[k]);
        }
      }
      assert.equal(bad.length, 0, bad.length + " differences:\n" + bad.slice(0, 6).join("\n"));
    } finally {
      dir.close();
    }
  });
}
