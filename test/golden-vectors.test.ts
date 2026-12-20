/**
 * Differential tests for the Lucene50 (compressing) term vectors reader: all flag combinations (terms only, positions,
 * offsets, positions+offsets, +payloads), documents with several vector fields (and the same field twice), documents
 * without vectors, multi-chunk segments, TermsEnum / PostingsEnum behaviour including the IllegalStateException cases,
 * clone / merge instance, RAM accounting. test/golden/vectors.json and vectors-corrupt.json were produced by the ORIGINAL
 * Lucene 5.2.1 (tools/golden/.../GoldenVectors.java), for every Lucene50 segment of every fixture index.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import type { TermVectorsReader } from "../src/codecs/TermVectorsReader.js";
import type { Fields } from "../src/index/Fields.js";
import { PostingsEnum } from "../src/index/PostingsEnum.js";
import { SegmentInfos } from "../src/index/SegmentInfos.js";
import type { SegmentInfo } from "../src/index/SegmentInfo.js";
import { TermsEnumSeekStatus } from "../src/index/TermsEnum.js";
import type { Directory } from "../src/store/Directory.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { IOContext } from "../src/store/IOContext.js";
import type { Accountable } from "../src/util/Accountable.js";
import { Bits } from "../src/util/Bits.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { Crc, h } from "./postings-dump-lib.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/vectors.json", import.meta.url), "utf8"));
const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));
const NO_MORE_DOCS = 2147483647;

import { ex, stripResource } from "./dv-dump-lib.js";
import { dumpDoc, tree } from "./tv-dump-lib.js";

function withReader<T>(dir: Directory, si: SegmentInfo, f: (r: TermVectorsReader) => T): T | null {
  const codec = si.getCodec()!;
  const segDir = si.getUseCompoundFile() ? codec.compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
  try {
    const fis = codec.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
    if (!fis.hasVectors()) return null;
    const r = codec.termVectorsFormat().vectorsReader(segDir, si, fis, IOContext.READ);
    try {
      return f(r);
    } finally {
      r.close();
    }
  } finally {
    if (si.getUseCompoundFile()) segDir.close();
  }
}

function dumpSegment(dir: Directory, si: SegmentInfo): any {
  const res = withReader(dir, si, (r) => {
    r.checkIntegrity();
    const o: any = { ram: r.ramBytesUsed(), toString: r.toString(), children: r.getChildResources().map((a) => tree(a, 3)), docs: [] };
    const all = new Crc();
    for (let d = 0; d < si.maxDoc(); d++) {
      const dd = dumpDoc(r, d);
      all.add(d + " " + dd);
      if (d < 12) o.docs.push(dd);
    }
    o.all = all.result();
    const cl = r.clone();
    const c2 = new Crc();
    for (let d = si.maxDoc() - 1; d >= 0; d--) c2.add(d + " " + dumpDoc(cl, d));
    cl.close();
    o.clone = c2.result();
    o.mergeSame = r.getMergeInstance() === r;
    o.ram2 = r.ramBytesUsed();
    try {
      r.get(si.maxDoc() + 5);
      o.outOfRange = "ok";
    } catch (x) {
      o.outOfRange = ex(x);
    }
    return o;
  });
  return res === null ? { none: true } : res;
}

for (const index of Object.keys(golden)) {
  test("term vectors reader vs Java: " + index, () => {
    const dir = FSDirectory.open(root + index);
    try {
      const sis = SegmentInfos.readLatestCommit(dir);
      const got: Record<string, any> = {};
      for (let s = 0; s < sis.size(); s++) {
        const si = sis.info(s).info;
        got[si.name] = dumpSegment(dir, si);
      }
      assert.deepEqual(Object.keys(got), Object.keys(golden[index]));
      for (const seg of Object.keys(got)) assert.deepEqual(got[seg], golden[index][seg], index + "/" + seg);
    } finally {
      dir.close();
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Damaged .tvd / .tvx / .cfs files: same outcome (exception class and message) as Java.
// ---------------------------------------------------------------------------------------------------------------
const corrupt: Record<string, string> = JSON.parse(readFileSync(new URL("./golden/vectors-corrupt.json", import.meta.url), "utf8"));

function touch(path: string, check: boolean): string {
  const dir = FSDirectory.open(path);
  try {
    const sis = SegmentInfos.readLatestCommit(dir);
    const acc = new Crc();
    for (let s = 0; s < sis.size(); s++) {
      const si = sis.info(s).info;
      withReader(dir, si, (r) => {
        if (check) r.checkIntegrity();
        else for (let d = 0; d < si.maxDoc(); d++) acc.add(d + " " + dumpDoc(r, d));
      });
    }
    return "OK " + acc.result();
  } catch (e) {
    return ex(e);
  } finally {
    dir.close();
  }
}

test("damaged term vectors files vs Java (" + Object.keys(corrupt).length + " cases)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "tscorrupt"));
  try {
    const bad: string[] = [];
    let n = 0;
    for (const key of Object.keys(corrupt)) {
      const [index, file, m] = key.split("/") as [string, string, string];
      const w = join(tmp, "w");
      rmSync(w, { recursive: true, force: true });
      cpSync(root + index, w, { recursive: true });
      const data = readFileSync(join(w, file));
      const v = Number(m.substring(1));
      const out = m[0] === "x" ? (() => { data[v]! ^= 0x55; return data; })() : data.subarray(0, v);
      writeFileSync(join(w, file), out);
      const norm = (x: string): string =>
        x.replace(/\/tmp\/(goldencorrupt|tscorrupt)[A-Za-z0-9]*\/w/g, "TMP")
          .replace(/EX:ArrayIndexOutOfBoundsException:[^|]*?(?= \|\||$)/g, "EX:ArrayIndexOutOfBoundsException:")
          .replace(/EX:(NullPointerException:Cannot read field[^|]*?|TypeError:Cannot read properties of null[^|]*?)(?= \|\||$)/g, "EX:NPE")
          .replace(/EX:(AssertionError|EOFException):null/g, "EX:$1:")
          // compound-reader messages list a HashMap-ordered set of files
          .replace(/files: \[([^\]]*)\]/g, (_m, l: string) => "files: [" + l.split(", ").sort().join(", ") + "]");
      let got = norm(touch(w, false) + " || " + touch(w, true));
      let want = norm(corrupt[key]!);
      // Java heap exhaustion on a huge corrupt array length is JVM-specific: only compare what follows it
      if (want.startsWith("EX:OutOfMemoryError:")) {
        want = want.slice(want.indexOf(" || ") + 4);
        got = got.slice(got.indexOf(" || ") + 4);
      }
      n++;
      if (got !== want) bad.push(key + "\n  java: " + corrupt[key] + "\n  ts:   " + got);
    }
    assert.equal(bad.length, 0, bad.length + " of " + n + " differ:\n" + bad.slice(0, 8).join("\n"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
