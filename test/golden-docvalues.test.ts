/**
 * Differential tests for the Lucene50 doc values producer (numeric: const / delta / gcd / table; binary: fixed /
 * variable / prefix-compressed with reverse index; sorted, sortedset, sortednumeric, single- and multi-valued; missing
 * values; extreme longs; merge instance; RAM accounting; TermsEnum over the dictionaries). test/golden/docvalues.json and
 * docvalues-corrupt.json were produced by the ORIGINAL Lucene 5.2.1 (tools/golden/.../GoldenDocValues.java), for the
 * core generation of every Lucene50 segment of every fixture index (updated generations: see the reader tests).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import type { DocValuesProducer } from "../src/codecs/DocValuesProducer.js";
import { DocValues } from "../src/index/DocValues.js";
import { DocValuesType } from "../src/index/DocValuesType.js";
import type { FieldInfo } from "../src/index/FieldInfo.js";
import { RandomAccessOrds } from "../src/index/RandomAccessOrds.js";
import { SegmentInfos } from "../src/index/SegmentInfos.js";
import type { SegmentInfo } from "../src/index/SegmentInfo.js";
import { SegmentReadState } from "../src/index/SegmentReadState.js";
import { SortedSetDocValues } from "../src/index/SortedSetDocValues.js";
import { TermsEnumSeekStatus } from "../src/index/TermsEnum.js";
import type { TermsEnum } from "../src/index/TermsEnum.js";
import type { Directory } from "../src/store/Directory.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { IOContext } from "../src/store/IOContext.js";
import type { Accountable } from "../src/util/Accountable.js";
import type { Bits } from "../src/util/Bits.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { Crc, h } from "./postings-dump-lib.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/docvalues.json", import.meta.url), "utf8"));
const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));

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

const copy = (b: BytesRef): BytesRef => BytesRef.deepCopyOf(b);

function probes(vc: number, lookup: (o: number) => BytesRef): BytesRef[] {
  const ps: BytesRef[] = [];
  ps.push(new BytesRef());
  ps.push(new BytesRef(new Uint8Array([0xff, 0xff, 0xff])));
  const step = Math.max(1, Math.trunc(vc / 48));
  const plusOf = (t: BytesRef, last?: number): BytesRef => {
    const plus = new Uint8Array(t.length + 1);
    plus.set(t.bytes.subarray(t.offset, t.offset + t.length), 0);
    if (last !== undefined) plus[t.length] = last;
    return new BytesRef(plus);
  };
  for (let o = 0; o < vc; o += step) {
    const t = copy(lookup(o));
    ps.push(t);
    ps.push(plusOf(t));
    if (t.length > 0) ps.push(new BytesRef(t.bytes.slice(t.offset, t.offset + t.length - 1)));
  }
  if (vc > 0) {
    const t = copy(lookup(vc - 1));
    ps.push(t);
    ps.push(plusOf(t, 0x7f));
  }
  return ps;
}

function termsEnumDump(vc: number, ps: BytesRef[], make: () => TermsEnum): string {
  const c = new Crc();
  let te = make();
  let t: BytesRef | null;
  let n = 0;
  while ((t = te.next()) !== null) {
    c.add(te.ord() + " " + h(t));
    if (++n > 100000) break;
  }
  c.add("after-end ord=" + te.ord());
  c.add("totalTermFreq=" + te.totalTermFreq());
  try {
    te.docFreq();
    c.add("docFreq ok");
  } catch (x) {
    c.add("docFreq " + ex(x));
  }
  try {
    te.postings(null, null, 0);
    c.add("postings ok");
  } catch (x) {
    c.add("postings " + ex(x));
  }
  te = make();
  for (const p of ps) {
    const st = te.seekCeil(p);
    c.add("ceil " + h(p) + " " + TermsEnumSeekStatus[st] + (st === TermsEnumSeekStatus.END ? "" : " " + te.ord() + " " + h(te.term())));
    const ok = te.seekExact(p);
    c.add("exact " + h(p) + " " + ok + (ok ? " " + te.ord() : ""));
    if (ok) {
      try {
        const ts = te.termState();
        te.seekExact(p, ts);
        c.add("state ok " + te.ord());
      } catch (x) {
        c.add("state " + ex(x));
      }
    }
  }
  te = make();
  const step = Math.max(1, Math.trunc(vc / 40));
  for (let o = vc - 1; o >= 0; o -= step) {
    te.seekExact(o);
    c.add("ord " + o + " " + h(te.term()) + " " + te.ord());
  }
  for (let o = 0; o < vc; o += step) {
    te.seekExact(o);
    c.add("ord " + o + " " + h(te.term()) + " " + te.ord());
    const nx = te.next();
    c.add("nx " + (nx === null ? "null" : h(nx)));
  }
  return c.result();
}

function bitsDump(b: Bits, maxDoc: number): string {
  const c = new Crc();
  for (let d = 0; d < maxDoc; d++) c.add(d + " " + b.get(d));
  return c.result() + " len=" + b.length();
}

/** every observable of one field (see GoldenDocValues.dumpField) */
function dumpField(p: DocValuesProducer, fi: FieldInfo, maxDoc: number): string {
  let sb = "type=" + DocValuesType[fi.getDocValuesType()];
  switch (fi.getDocValuesType()) {
    case DocValuesType.NUMERIC: {
      const nv = p.getNumeric(fi);
      const c = new Crc();
      for (let d = 0; d < maxDoc; d++) c.add(d + " " + nv.get(d));
      sb += " values=" + c.result();
      break;
    }
    case DocValuesType.BINARY: {
      const bv = p.getBinary(fi);
      const c = new Crc();
      for (let d = 0; d < maxDoc; d++) c.add(d + " " + h(bv.get(d)));
      sb += " values=" + c.result();
      break;
    }
    case DocValuesType.SORTED: {
      const sv = p.getSorted(fi);
      const c = new Crc();
      for (let d = 0; d < maxDoc; d++) c.add(d + " " + sv.getOrd(d) + " " + h(sv.get(d)));
      const vc = sv.getValueCount();
      sb += " vc=" + vc + " values=" + c.result();
      const o = new Crc();
      for (let k = 0; k < vc; k++) o.add(k + " " + h(sv.lookupOrd(k)));
      sb += " ords=" + o.result();
      const ps = probes(vc, (k) => sv.lookupOrd(k));
      const lt = new Crc();
      for (const b of ps) lt.add(h(b) + " " + sv.lookupTerm(b));
      sb += " lookups=" + lt.result();
      sb += " te=" + termsEnumDump(vc, ps, () => sv.termsEnum());
      break;
    }
    case DocValuesType.SORTED_SET: {
      const ss = p.getSortedSet(fi);
      const c = new Crc();
      for (let d = 0; d < maxDoc; d++) {
        ss.setDocument(d);
        let l = d + ":";
        let ord: number;
        while ((ord = ss.nextOrd()) !== SortedSetDocValues.NO_MORE_ORDS) l += " " + ord;
        if (ss instanceof RandomAccessOrds) {
          l += " card=" + ss.cardinality();
          for (let k = 0; k < ss.cardinality(); k++) l += " at" + k + "=" + ss.ordAt(k);
        }
        c.add(l);
      }
      const vc = ss.getValueCount();
      sb += " vc=" + vc + " singleton=" + (DocValues.unwrapSingleton(ss) !== null) + " values=" + c.result();
      const o = new Crc();
      for (let k = 0; k < vc; k++) o.add(k + " " + h(ss.lookupOrd(k)));
      sb += " ords=" + o.result();
      const ps = probes(vc, (k) => ss.lookupOrd(k));
      const lt = new Crc();
      for (const b of ps) lt.add(h(b) + " " + ss.lookupTerm(b));
      sb += " lookups=" + lt.result();
      sb += " te=" + termsEnumDump(vc, ps, () => ss.termsEnum());
      break;
    }
    case DocValuesType.SORTED_NUMERIC: {
      const sn = p.getSortedNumeric(fi);
      const c = new Crc();
      for (let d = 0; d < maxDoc; d++) {
        sn.setDocument(d);
        let l = d + ": n=" + sn.count();
        for (let k = 0; k < sn.count(); k++) l += " " + sn.valueAt(k);
        c.add(l);
      }
      sb += " singleton=" + (DocValues.unwrapSingleton(sn) !== null) + " values=" + c.result();
      break;
    }
    default:
      throw new Error("unexpected type");
  }
  sb += " dwf=" + bitsDump(p.getDocsWithField(fi), maxDoc);
  return sb;
}

function tree(a: Accountable, depth: number): string {
  let sb = a.toString() + "|" + a.ramBytesUsed();
  if (depth > 0) {
    const cs = a.getChildResources();
    if (cs.length > 0) sb += "{" + cs.map((c) => tree(c, depth - 1)).join(";") + "}";
  }
  return sb;
}

function readFis(segDir: Directory, si: SegmentInfo) {
  return si.getCodec()!.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
}

function withProducer<T>(dir: Directory, si: SegmentInfo, f: (p: DocValuesProducer, fis: ReturnType<typeof readFis>) => T): T | null {
  const codec = si.getCodec()!;
  const segDir = si.getUseCompoundFile() ? codec.compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
  try {
    const fis = readFis(segDir, si);
    if (!fis.hasDocValues()) return null;
    const p = codec.docValuesFormat().fieldsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ));
    try {
      return f(p, fis);
    } finally {
      p.close();
    }
  } finally {
    if (si.getUseCompoundFile()) segDir.close();
  }
}

function dumpSegment(dir: Directory, si: SegmentInfo): any {
  const r = withProducer(dir, si, (p, fis) => {
    p.checkIntegrity();
    const o: any = { ram0: p.ramBytesUsed(), toString0: p.toString(), fields: {} };
    for (const fi of fis) {
      if (fi.getDocValuesType() === DocValuesType.NONE) continue;
      o.fields[fi.name] = { dump: dumpField(p, fi, si.maxDoc()), ram: p.ramBytesUsed() };
    }
    o.ram1 = p.ramBytesUsed();
    o.toString1 = p.toString();
    o.children = p.getChildResources().map((a) => tree(a, 4));
    const mi = p.getMergeInstance();
    try {
      const c = new Crc();
      for (const fi of fis) {
        if (fi.getDocValuesType() === DocValuesType.NONE) continue;
        c.add(fi.name + " " + dumpField(mi, fi, si.maxDoc()));
      }
      o.merge = c.result();
      o.mergeRam = mi.ramBytesUsed();
      o.mergeToString = mi.toString();
    } finally {
      mi.close();
    }
    o.ram2 = p.ramBytesUsed();
    return o;
  });
  return r === null ? { none: true } : r;
}

for (const index of Object.keys(golden)) {
  test("doc values producer vs Java: " + index, () => {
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
// Damaged .dvd / .dvm / .cfs files: same outcome (exception class and message) as Java.
// ---------------------------------------------------------------------------------------------------------------
const corrupt: Record<string, string> = JSON.parse(readFileSync(new URL("./golden/docvalues-corrupt.json", import.meta.url), "utf8"));

function touch(path: string, check: boolean): string {
  const dir = FSDirectory.open(path);
  try {
    const sis = SegmentInfos.readLatestCommit(dir);
    const acc = new Crc();
    for (let s = 0; s < sis.size(); s++) {
      const si = sis.info(s).info;
      withProducer(dir, si, (p, fis) => {
        if (check) p.checkIntegrity();
        else for (const fi of fis) if (fi.getDocValuesType() !== DocValuesType.NONE) acc.add(fi.name + " " + dumpField(p, fi, si.maxDoc()));
      });
    }
    return "OK " + acc.result();
  } catch (e) {
    return ex(e);
  } finally {
    dir.close();
  }
}

test("damaged doc values files vs Java (" + Object.keys(corrupt).length + " cases)", () => {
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
