/**
 * Differential tests for the classic query parser (QueryParser, MultiFieldQueryParser, QueryParserBase)
 * test/golden/queryparser.json.gz was produced by the ORIGINAL Lucene 5.2.1 (tools/golden/org/apache/lucene/queryparser/GoldenQP.java).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { qpDump } from "./queryparser-dump-lib.js";

const golden: Record<string, string> = JSON.parse(gunzipSync(readFileSync(new URL("./golden/queryparser.json.gz", import.meta.url))).toString("utf8"));
const got = qpDump();

for (const key of Object.keys(golden)) {
  test("query parser vs Java: " + key, () => {
    assert.equal(got[key], golden[key]);
  });
}

test("query parser: same keys", () => {
  assert.deepEqual(Object.keys(got).sort(), Object.keys(golden).sort());
});
