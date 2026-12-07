/**
 * Differential tests for the index reader layer (DirectoryReader / StandardDirectoryReader / SegmentReader /
 * CodecReader / MultiReader / MultiFields / MultiTerms(Enum) / MultiPostingsEnum / MultiBits / IndexCommit).
 * test/golden/reader.json was produced by the ORIGINAL Lucene 5.2.1 (tools/golden/.../GoldenReader.java). Only
 * indexes without norms / doc values / term vectors are covered until milestone M4.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import { IndexCommit } from "../src/index/IndexCommit.js";
import { DirectoryReader } from "../src/index/DirectoryReader.js";
import type { IndexReader } from "../src/index/IndexReader.js";
import type { LeafReader } from "../src/index/LeafReader.js";
import { MultiFields } from "../src/index/MultiFields.js";
import { MultiReader } from "../src/index/MultiReader.js";
import { PostingsEnum } from "../src/index/PostingsEnum.js";
import type { SegmentReader } from "../src/index/SegmentReader.js";
import { Term } from "../src/index/Term.js";
import { StoredFieldVisitor, StoredFieldVisitorStatus } from "../src/index/StoredFieldVisitor.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { Accountables } from "../src/util/Accountables.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { Crc, dumpField, drain } from "./postings-dump-lib.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/reader.json", import.meta.url), "utf8"));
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

const ex = (t: unknown): string => (t as Error).constructor.name + ":" + stripResource((t as Error).message ?? null);
const tryOp = (op: () => string): string => {
  try {
    return op();
  } catch (t) {
    return "EX:" + ex(t);
  }
};

function commitInfo(c: IndexCommit): Record<string, any> {
  const files = Array.from(c.getFileNames()).sort();
  const ud = Array.from(c.getUserData().entries())
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => k + "=" + v);
  return { name: c.getSegmentsFileName(), gen: c.getGeneration(), segs: c.getSegmentCount(), deleted: c.isDeleted(), files, userData: ud, toString: c.toString() };
}

const termProbe = (r: IndexReader, field: string, text: string): string => {
  const t = new Term(field, text);
  return field + ":" + text + " df=" + r.docFreq(t) + " ttf=" + r.totalTermFreq(t);
};

class NoVisitor extends StoredFieldVisitor {
  constructor() {
    super();
  }
  override needsField(): StoredFieldVisitorStatus {
    return StoredFieldVisitorStatus.NO;
  }
}

function leafDump(lr: LeafReader): any {
  const sr = lr as SegmentReader;
  const o: any = {};
  o.name = sr.getSegmentName();
  o.toString = sr.toString();
  o.maxDoc = sr.maxDoc();
  o.numDocs = sr.numDocs();
  o.hasDeletions = sr.hasDeletions();
  o.liveDocs = sr.getLiveDocs() !== null ? sr.getLiveDocs()!.length() : -1;
  o.ram = sr.ramBytesUsed();
  o.children = sr.getChildResources().map((a) => a.toString() + "|" + a.ramBytesUsed());
  sr.checkIntegrity();
  const fis: string[] = [];
  for (const fi of sr.getFieldInfos()) fis.push(fi.number + ":" + fi.name + ":" + javaIndexOptions(fi.getIndexOptions()));
  o.fieldInfos = fis;
  o.fields = sr.fields().size();
  o.dv = "" + sr.getNumericDocValues("f_pos") + sr.getBinaryDocValues("id") + sr.getSortedDocValues("id") + sr.getNormValues("f_pos") + sr.getDocsWithField("id");
  o.probes = [
    termProbe(sr, "f_pos", "common"),
    termProbe(sr, "f_docs", "t00001"),
    termProbe(sr, "f_off", "t00042"),
    termProbe(sr, "nofield", "x"),
    termProbe(sr, "f_pay", "zzzz"),
  ];
  o.sumDocFreq = sr.getSumDocFreq("f_pos");
  o.docCount = sr.getDocCount("f_pos");
  o.sumTTF = sr.getSumTotalTermFreq("f_pos");
  o.sumDocFreqMissing = sr.getSumDocFreq("nofield");
  o.docCountMissing = sr.getDocCount("nofield");
  const pe = sr.postings(new Term("f_pos", "common"), PostingsEnum.POSITIONS);
  const c = new Crc();
  if (pe !== null) drain(pe, PostingsEnum.POSITIONS, c, true, Number.MAX_SAFE_INTEGER);
  o.postings = pe === null ? "null" : c.result();
  o.postingsMissing = sr.postings(new Term("f_pos", "nothere")) === null;
  o.docOutOfBounds = tryOp(() => {
    sr.document(sr.maxDoc(), new NoVisitor());
    return "ok";
  });
  o.tvOutOfBounds = tryOp(() => "" + sr.getTermVectors(sr.maxDoc()));
  o.refCount = sr.getRefCount();
  return o;
}

import { IndexOptions } from "../src/index/IndexOptions.js";
const javaIndexOptions = (io: IndexOptions): string => IndexOptions[io];

function fieldsDump(r: IndexReader): Record<string, any> {
  const fields = MultiFields.getFields(r);
  const live = MultiFields.getLiveDocs(r);
  const o: any = {};
  o.size = fields.size();
  const names: string[] = [];
  for (const f of fields) names.push(f);
  o.names = names;
  o.live = live === null ? null : { len: live.length() };
  if (live !== null) {
    const c = new Crc();
    for (let i = 0; i < live.length(); i++) c.add(i + " " + live.get(i));
    o.liveCrc = c.result();
  }
  const fs: Record<string, any> = {};
  for (const f of names) fs[f] = dumpField(fields.terms(f)!, live);
  o.fields = fs;
  o.missing = fields.terms("nonexistent") === null;
  o.getTerms = MultiFields.getTerms(r, "f_pos") !== null;
  const pe = MultiFields.getTermDocsEnum(r, live, "f_pos", new BytesRef("common"));
  const c1 = new Crc();
  if (pe !== null) drain(pe, PostingsEnum.FREQS, c1, false, Number.MAX_SAFE_INTEGER);
  o.docsEnum = pe === null ? "null" : c1.result();
  const pp = MultiFields.getTermPositionsEnum(r, live, "f_pay", new BytesRef("common"));
  const c2 = new Crc();
  if (pp !== null) drain(pp, PostingsEnum.ALL, c2, true, Number.MAX_SAFE_INTEGER);
  o.positionsEnum = pp === null ? "null" : c2.result();
  o.docsEnumMissing = MultiFields.getTermDocsEnum(r, live, "f_pos", new BytesRef("nothere")) === null;
  return o;
}

function readerDump(dir: FSDirectory): Record<string, any> {
  const o: any = {};
  o.indexExists = DirectoryReader.indexExists(dir);
  const commits: any[] = [];
  try {
    for (const c of DirectoryReader.listCommits(dir)) commits.push(commitInfo(c));
  } catch (t) {
    commits.push("EX:" + ex(t));
  }
  o.commits = commits;
  if (!DirectoryReader.indexExists(dir)) {
    o.open = tryOp(() => {
      DirectoryReader.open(dir);
      return "ok";
    });
    return o;
  }
  const r = DirectoryReader.open(dir);
  try {
    o.toString = r.toString();
    o.numDocs = r.numDocs();
    o.maxDoc = r.maxDoc();
    o.numDeleted = r.numDeletedDocs();
    o.hasDeletions = r.hasDeletions();
    o.version = r.getVersion();
    o.current = r.isCurrent();
    o.refCount = r.getRefCount();
    o.indexCommit = commitInfo(r.getIndexCommit());
    o.reopen = DirectoryReader.openIfChanged(r) === null;
    const cs = DirectoryReader.listCommits(dir);
    const old = DirectoryReader.openIfChanged(r, cs[0]);
    o.reopenOldest = old === null ? null : old.toString();
    if (old !== null) old.close();
    const leaves: any[] = [];
    for (const ctx of r.leaves()) {
      leaves.push({ ord: ctx.ord, docBase: ctx.docBase, docBaseInParent: ctx.docBaseInParent, ordInParent: ctx.ordInParent, top: ctx.isTopLevel, reader: leafDump(ctx.reader()) });
    }
    o.leaves = leaves;
    const top = r.getContext();
    o.context = { children: top.children()!.length, leaves: top.leaves().length, top: top.isTopLevel };
    o.probes = [
      termProbe(r, "f_pos", "common"),
      termProbe(r, "f_docs", "t00001"),
      termProbe(r, "f_off", "t00042"),
      termProbe(r, "nofield", "x"),
      termProbe(r, "f_pay", "single5"),
      termProbe(r, "f_freqs", "t05000"),
    ];
    o.sums = ["f_docs", "f_freqs", "f_pos", "f_off", "f_pay", "id", "nofield"].map((f) => f + " " + r.getSumDocFreq(f) + " " + r.getDocCount(f) + " " + r.getSumTotalTermFreq(f));
    const docs: string[] = [];
    for (let d = 0; d < r.maxDoc(); d += Math.max(1, Math.floor(r.maxDoc() / 50))) {
      docs.push(d + ":" + Array.from(r.document(d)).length + ":" + Array.from(r.document(d, ["id"])).length);
    }
    o.docs = docs;
    o.docMinus = tryOp(() => "" + r.document(-1));
    o.docMax = tryOp(() => "" + r.document(r.maxDoc()));
    const tv: string[] = [];
    for (let d = 0; d < r.maxDoc(); d += Math.max(1, Math.floor(r.maxDoc() / 20))) tv.push(d + ":" + (r.getTermVectors(d) === null ? "null" : "fields") + ":" + r.getTermVector(d, "f_pos"));
    o.termVectors = tv;
    o.fields = fieldsDump(r);
    const mr = new MultiReader([r, r], false);
    try {
      const m: any = {};
      m.toString = mr.toString().replace(/StandardDirectoryReader\([^)]*\)/g, "SDR");
      m.numDocs = mr.numDocs();
      m.maxDoc = mr.maxDoc();
      m.leaves = mr.leaves().length;
      m.probes = [termProbe(mr, "f_pos", "common"), termProbe(mr, "f_docs", "t00001")];
      m.refCount = r.getRefCount();
      m.fields = fieldsDump(mr);
      o.multi = m;
    } finally {
      mr.close();
    }
    o.refCountAfter = r.getRefCount();
  } finally {
    r.close();
  }
  return o;
}

for (const name of Object.keys(golden)) {
  test("reader: " + name, () => {
    const dir = FSDirectory.open(root + name);
    try {
      const got = readerDump(dir);
      const exp = golden[name];
      assert.deepEqual(Object.keys(got), Object.keys(exp));
      for (const key of Object.keys(exp)) {
        if (key === "leaves") {
          assert.equal(got.leaves.length, exp.leaves.length);
          for (let i = 0; i < exp.leaves.length; i++) {
            for (const k of Object.keys(exp.leaves[i])) {
              if (k === "reader") for (const k2 of Object.keys(exp.leaves[i].reader)) assert.deepEqual(got.leaves[i].reader[k2], exp.leaves[i].reader[k2], name + "/leaf" + i + "/" + k2);
              else assert.deepEqual(got.leaves[i][k], exp.leaves[i][k], name + "/leaf" + i + "/" + k);
            }
          }
        } else if (key === "fields" || key === "multi") {
          const flds = key === "multi" ? [["multi.fields", got.multi.fields, exp.multi.fields]] : [["fields", got.fields, exp.fields]];
          if (key === "multi") for (const k of Object.keys(exp.multi)) if (k !== "fields") assert.deepEqual(got.multi[k], exp.multi[k], name + "/multi/" + k);
          for (const [label, g, e] of flds as [string, any, any][]) {
            for (const k of Object.keys(e)) {
              if (k === "fields") {
                for (const f of Object.keys(e.fields)) for (const k2 of Object.keys(e.fields[f])) assert.deepEqual(g.fields[f][k2], e.fields[f][k2], name + "/" + label + "/" + f + "/" + k2);
              } else assert.deepEqual(g[k], e[k], name + "/" + label + "/" + k);
            }
          }
        } else {
          assert.deepEqual(got[key], exp[key], name + "/" + key);
        }
      }
    } finally {
      dir.close();
    }
  });
}
