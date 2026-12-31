/**
 * Differential tests for the analysis chain (StandardAnalyzer, StopAnalyzer, SimpleAnalyzer, WhitespaceAnalyzer, KeywordAnalyzer, CharArraySet/Map)
 * test/golden/analysis.json.gz was produced by the ORIGINAL Lucene 5.2.1 (tools/golden/org/apache/lucene/analysis/GoldenAnalysis.java).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { analysisDump } from "./analysis-dump-lib.js";

const golden: Record<string, string> = JSON.parse(gunzipSync(readFileSync(new URL("./golden/analysis.json.gz", import.meta.url))).toString("utf8"));
const got = analysisDump();

for (const key of Object.keys(golden)) {
  test("analysis vs Java: " + key, () => {
    assert.equal(got[key], golden[key]);
  });
}

test("analysis: same keys", () => {
  assert.deepEqual(Object.keys(got).sort(), Object.keys(golden).sort());
});
