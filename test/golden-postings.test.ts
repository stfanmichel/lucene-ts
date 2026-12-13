/**
 * Differential tests for the terms / postings read path (BlockTreeTermsReader, SegmentTermsEnum, Lucene50PostingsReader,
 * Lucene50SkipReader, ForUtil, PerFieldPostingsFormat). test/golden/postings.json was produced by the ORIGINAL Lucene
 * 5.2.1 (tools/golden/org/apache/lucene/index/GoldenPostings.java) over postings-cfs / postings-nocfs in
 * test/fixtures/indexes: several segments, every IndexOptions, payloads + offsets, floor blocks, multi-level skip
 * lists, singleton terms, deleted documents.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import { FieldReader } from "../src/codecs/blocktree/FieldReader.js";
import type { FieldsProducer } from "../src/codecs/FieldsProducer.js";
import { PostingsEnum } from "../src/index/PostingsEnum.js";
import { SegmentInfos } from "../src/index/SegmentInfos.js";
import { SegmentReadState } from "../src/index/SegmentReadState.js";
import type { Terms } from "../src/index/Terms.js";
import { TermsEnum } from "../src/index/TermsEnum.js";
import { DocIdSetIterator } from "../src/search/DocIdSetIterator.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { IOContext } from "../src/store/IOContext.js";
import { Accountables } from "../src/util/Accountables.js";
import type { Bits } from "../src/util/Bits.js";
import { BytesRef } from "../src/util/BytesRef.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/postings.json", import.meta.url), "utf8"));
// Lucene 4.x indexes (Lucene40BlockTreeTermsReader + Lucene40/Lucene41PostingsReader), produced by the original 5.2.1
// with the backward-codecs jar over every index.4.* fixture, dvupdates.4.8.0 and moreterms.4.0.0.
const golden4x: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/postings4x.json", import.meta.url), "utf8"));
Object.assign(golden, golden4x);
const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));

import { Crc, dumpField, drain, h } from "./postings-dump-lib.js";
export function openSegment(dir: FSDirectory, i: number, sis: SegmentInfos) {
  const sci = sis.info(i);
  const si = sci.info;
  const codec = si.getCodec()!;
  const segDir = si.getUseCompoundFile() ? codec.compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
  const fis = codec.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
  const live = sci.hasDeletions() ? codec.liveDocsFormat().readLiveDocs(dir, sci, IOContext.READ) : null;
  const fp = codec.postingsFormat().fieldsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ));
  return { si, segDir, fp, live };
}

function dumpIndex(path: string): Record<string, any> {
  const dir = FSDirectory.open(path);
  try {
    const sis = SegmentInfos.readLatestCommit(dir);
    const out: Record<string, any> = {};
    for (let s = 0; s < sis.size(); s++) {
      const { si, segDir, fp, live } = openSegment(dir, s, sis);
      try {
        const seg: Record<string, any> = {};
        fp.checkIntegrity();
        seg.producer = fp.toString();
        seg.ram = fp.ramBytesUsed();
        seg.size = fp.size();
        seg.children = Accountables.toString(fp).length;
        const fields: Record<string, any> = {};
        for (const field of fp) fields[field] = dumpField(fp.terms(field)!, live);
        seg.fields = fields;
        seg.missing = fp.terms("nonexistent") === null;
        const mi: FieldsProducer = fp.getMergeInstance();
        try {
          seg.mergeFields = mi.size();
        } finally {
          mi.close();
        }
        out[si.name] = seg;
      } finally {
        fp.close();
        if (si.getUseCompoundFile()) segDir.close();
      }
    }
    return out;
  } finally {
    dir.close();
  }
}

for (const name of ["postings-cfs", "postings-nocfs", ...Object.keys(golden4x)]) {
  test("postings: " + name, () => {
    const exp = golden[name];
    assert.ok(exp, "no golden for " + name);
    const got = dumpIndex(root + name);
    assert.deepEqual(Object.keys(got), Object.keys(exp));
    for (const seg of Object.keys(exp)) {
      for (const key of ["producer", "size", "children", "missing", "mergeFields", "ram"]) assert.deepEqual(got[seg][key], exp[seg][key], name + "/" + seg + "/" + key);
      assert.deepEqual(Object.keys(got[seg].fields), Object.keys(exp[seg].fields));
      for (const f of Object.keys(exp[seg].fields)) {
        for (const key of Object.keys(exp[seg].fields[f])) {
          assert.deepEqual(got[seg].fields[f][key], exp[seg].fields[f][key], name + "/" + seg + "/" + f + "/" + key);
        }
      }
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Damaged .tim / .tip / .doc / .pos / .pay / .cfs files: same outcome (exception class and message) as Java, reading
// every term and posting and, separately, checking integrity.
// ---------------------------------------------------------------------------------------------------------------
const corrupt: Record<string, string> = JSON.parse(readFileSync(new URL("./golden/postings-corrupt.json", import.meta.url), "utf8"));
// 4.x indexes (.tim/.tip/.frq/.prx/.doc/.pos/.pay/.cfs of the first segment):
Object.assign(corrupt, JSON.parse(readFileSync(new URL("./golden/postings4x-corrupt.json", import.meta.url), "utf8")));

/** Removes "(resource ...)" / "(resource=...)" with balanced parentheses, like the Java harness. */
function stripResource(m: string | null): string {
  if (m === null) return "null";
  for (;;) {
    const i = m.indexOf("(resource");
    if (i < 0) return m;
    let depth = 0;
    let j = i;
    for (; j < m.length; j++) {
      const c = m[j];
      if (c === "(") depth++;
      else if (c === ")" && --depth === 0) break;
    }
    m = m.substring(0, i) + "(RES)" + m.substring(Math.min(j + 1, m.length));
  }
}

function touch(path: string, check: boolean): string {
  const dir = FSDirectory.open(path);
  try {
    const sis = SegmentInfos.readLatestCommit(dir);
    const acc = new Crc();
    for (let s = 0; s < sis.size(); s++) {
      const { si, segDir, fp } = openSegment(dir, s, sis);
      try {
        if (check) {
          fp.checkIntegrity();
        } else {
          for (const field of fp) {
            const terms = fp.terms(field)!;
            acc.add(field + " " + terms.size() + " " + terms.getSumDocFreq() + " " + h(terms.getMin()) + " " + h(terms.getMax()));
            const te = terms.iterator();
            let reuse: PostingsEnum | null = null;
            let t: BytesRef | null;
            while ((t = te.next()) !== null) {
              reuse = te.postings(null, reuse, PostingsEnum.ALL)!;
              const c = new Crc();
              drain(reuse, PostingsEnum.ALL, c, terms.hasPositions(), Number.MAX_SAFE_INTEGER);
              acc.add(h(t) + " " + te.docFreq() + " " + c.result());
            }
          }
        }
      } finally {
        fp.close();
        if (si.getUseCompoundFile()) segDir.close();
      }
    }
    return "OK " + acc.result();
  } catch (e) {
    return "EX:" + (e as Error).constructor.name + ":" + stripResource((e as Error).message ?? null);
  } finally {
    dir.close();
  }
}

test("damaged postings files vs Java (" + Object.keys(corrupt).length + " cases)", () => {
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
          // messages that only exist in the JVM: array bounds, helpful NPE, null messages
          .replace(/EX:ArrayIndexOutOfBoundsException:[^|]*?(?= \|\||$)/g, "EX:ArrayIndexOutOfBoundsException:")
          .replace(/EX:(NullPointerException:Cannot (?:read field|invoke)[^|]*?|TypeError:Cannot read properties of null[^|]*?)(?= \|\||$)/g, "EX:NPE")
          .replace(/EX:(AssertionError|EOFException):null/g, "EX:$1:");
      const got = norm(touch(w, false) + " || " + touch(w, true));
      n++;
      if (got !== norm(corrupt[key]!)) bad.push(key + "\n  java: " + corrupt[key] + "\n  ts:   " + got);
    }
    assert.equal(bad.length, 0, bad.length + " of " + n + " differ:\n" + bad.slice(0, 8).join("\n"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
