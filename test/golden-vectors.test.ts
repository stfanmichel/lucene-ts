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

const ex = (t: unknown): string => {
  const e = t as Error;
  return "EX:" + e.constructor.name + ":" + stripResource(e.message === "" ? null : (e.message ?? null));
};


function dumpPostings(pe: PostingsEnum | null, c: Crc, prefix: string, misuse: boolean): void {
  if (pe === null) {
    c.add(prefix + " postings=null");
    return;
  }
  if (misuse) {
    try { pe.freq(); c.add(prefix + " freq-before ok"); } catch (x) { c.add(prefix + " freq-before " + ex(x)); }
    try { pe.nextPosition(); c.add(prefix + " pos-before ok"); } catch (x) { c.add(prefix + " pos-before " + ex(x)); }
  }
  const d = pe.nextDoc();
  c.add(prefix + " doc=" + d + " docID=" + pe.docID() + " cost=" + pe.cost());
  if (d === NO_MORE_DOCS) return;
  const freq = pe.freq();
  c.add(prefix + " freq=" + freq);
  if (misuse) {
    try { pe.startOffset(); c.add(prefix + " so-before ok"); } catch (x) { c.add(prefix + " so-before " + ex(x)); }
  }
  for (let i = 0; i < freq; i++) {
    const p = pe.nextPosition();
    c.add(prefix + " p" + i + "=" + p + " so=" + pe.startOffset() + " eo=" + pe.endOffset() + " pl=" + h(pe.getPayload()));
  }
  if (misuse) {
    try { pe.nextPosition(); c.add(prefix + " pos-past ok"); } catch (x) { c.add(prefix + " pos-past " + ex(x)); }
  }
  c.add(prefix + " next=" + pe.nextDoc() + " docID=" + pe.docID());
  if (misuse) {
    try { pe.freq(); c.add(prefix + " freq-after ok"); } catch (x) { c.add(prefix + " freq-after " + ex(x)); }
  }
}

function dumpDoc(r: TermVectorsReader, doc: number): string {
  const c = new Crc();
  const fs: Fields | null = r.get(doc);
  if (fs === null) return "null";
  c.add("size=" + fs.size());
  const names: string[] = [];
  for (const f of fs) names.push(f);
  c.add("names=[" + names.join(", ") + "]");
  c.add("missing=" + (fs.terms("nope") === null));
  let mode = 0;
  for (const f of names) {
    const t = fs.terms(f);
    if (t === null) {
      c.add(f + " terms=null");
      continue;
    }
    c.add(f + " size=" + t.size() + " sumTTF=" + t.getSumTotalTermFreq() + " sumDF=" + t.getSumDocFreq() + " dc=" + t.getDocCount() + " freqs=" + t.hasFreqs() + " off=" + t.hasOffsets() + " pos=" + t.hasPositions() + " pay=" + t.hasPayloads());
    let te = t.iterator();
    let b: BytesRef | null;
    const terms: BytesRef[] = [];
    let reuse: PostingsEnum | null = null;
    while ((b = te.next()) !== null) {
      terms.push(BytesRef.deepCopyOf(b));
      c.add(f + " term=" + h(b) + " df=" + te.docFreq() + " ttf=" + te.totalTermFreq());
      const misuse = mode++ % 7 === 0;
      let pe = te.postings(null, reuse, PostingsEnum.ALL);
      dumpPostings(pe, c, f + " ALL", misuse);
      reuse = pe;
      pe = te.postings(null, null, PostingsEnum.FREQS);
      dumpPostings(pe, c, f + " FREQS", false);
      pe = te.postings(new Bits.MatchNoBits(1), null, PostingsEnum.ALL);
      c.add(f + " deleted: " + (pe === null ? "null" : "" + pe.nextDoc()));
      pe = te.postings(null, null, PostingsEnum.ALL | (1 << 14));
      c.add(f + " oldnull: " + (pe === null ? "null" : "enum"));
    }
    try { te.ord(); c.add(f + " ord ok"); } catch (x) { c.add(f + " ord " + ex(x)); }
    try { te.seekExact(0); c.add(f + " seekExact ok"); } catch (x) { c.add(f + " seekExact " + ex(x)); }
    // seeks: ceil on every term and just-after, in a scrambled order
    te = t.iterator();
    for (let i = terms.length - 1; i >= 0; i -= 2) {
      const x = terms[i]!;
      let st = te.seekCeil(x);
      c.add(f + " ceil " + h(x) + " " + TermsEnumSeekStatus[st] + (st === TermsEnumSeekStatus.END ? "" : " " + h(te.term())));
      const ok = te.seekExact(x);
      c.add(f + " exact " + h(x) + " " + ok);
      const plus = new Uint8Array(x.length + 1);
      plus.set(x.bytes.subarray(x.offset, x.offset + x.length), 0);
      st = te.seekCeil(new BytesRef(plus));
      c.add(f + " ceil+ " + TermsEnumSeekStatus[st] + (st === TermsEnumSeekStatus.END ? "" : " " + h(te.term())));
    }
  }
  return c.result();
}

function tree(a: Accountable, depth: number): string {
  let sb = a.toString() + "|" + a.ramBytesUsed();
  if (depth > 0) {
    const cs = a.getChildResources();
    if (cs.length > 0) sb += "{" + cs.map((c) => tree(c, depth - 1)).join(";") + "}";
  }
  return sb;
}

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
        got[si.name] = si.getCodec()!.getName() !== "Lucene50" ? { skipped: si.getCodec()!.getName() } : dumpSegment(dir, si);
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
