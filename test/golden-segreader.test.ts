/**
 * End-to-end differential test of SegmentReader on EVERY fixture index: stored fields, postings (with live docs), norms,
 * doc values (incl. generation updates: dvupdates / gen-dvupdates), term vectors, field infos, RAM accounting, resource tree.
 * test/golden/segreader.json was produced by the ORIGINAL Lucene 5.2.1 (tools/golden/.../GoldenSegReader.java).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import { DirectoryReader } from "../src/index/DirectoryReader.js";
import { DocValuesType } from "../src/index/DocValuesType.js";
import { IndexOptions } from "../src/index/IndexOptions.js";
import type { SegmentReader } from "../src/index/SegmentReader.js";
import { SortedSetDocValues } from "../src/index/SortedSetDocValues.js";
import { StoredFieldVisitor, StoredFieldVisitorStatus } from "../src/index/StoredFieldVisitor.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import type { Bits } from "../src/util/Bits.js";
import { Crc, dumpField as dumpPostingsField, h } from "./postings-dump-lib.js";
import { dumpField as dumpDvField, ex, tree } from "./dv-dump-lib.js";
import { dumpDoc as dumpTv } from "./tv-dump-lib.js";
import { dumpDoc as dumpStored } from "./sf-dump-lib.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/segreader.json", import.meta.url), "utf8"));
const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));

class NoVisitor extends StoredFieldVisitor {
  constructor() {
    super();
  }
  override needsField(): StoredFieldVisitorStatus {
    return StoredFieldVisitorStatus.NO;
  }
}

/** JSON.stringify with the escaping of GoldenSegments.js (control characters as \\uXXXX). */
const javaJson = (o: unknown): string =>
  JSON.stringify(o).replace(/\\(\\|"|n|r|t|b|f)/g, (m, c: string) =>
    c === "\\" || c === '"' ? m : "\\u" + { n: 10, r: 13, t: 9, b: 8, f: 12 }[c as "n"]!.toString(16).padStart(4, "0"),
  );

/** sorts the ";"-separated sub-resources (depth 0 inside the outer braces) of a resource tree string */
function normChild(s: string): string {
  const i = s.indexOf("{");
  if (i < 0) return s;
  const inner = s.substring(i + 1, s.length - 1);
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let k = 0; k < inner.length; k++) {
    const c = inner[k];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ";" && depth === 0) {
      parts.push(inner.substring(start, k));
      start = k + 1;
    }
  }
  parts.push(inner.substring(start));
  return s.substring(0, i) + "{" + parts.sort().join(";") + "}";
}

function bits(b: Bits | null, maxDoc: number): string {
  if (b === null) return "null";
  const c = new Crc();
  for (let d = 0; d < maxDoc; d++) c.add(d + " " + b.get(d));
  return c.result() + " len=" + b.length();
}

function leaf(sr: SegmentReader): Record<string, any> {
  const maxDoc = sr.maxDoc();
  const o: any = {};
  o.name = sr.getSegmentName();
  o.toString = sr.toString();
  o.maxDoc = maxDoc;
  o.numDocs = sr.numDocs();
  o.ram = sr.ramBytesUsed();
  o.children = sr.getChildResources().map((a) => tree(a, 2));
  sr.checkIntegrity();
  o.live = bits(sr.getLiveDocs(), maxDoc);
  o.fieldInfos = Array.from(sr.getFieldInfos()).map(
    (fi) =>
      `${fi.number}:${fi.name}:${IndexOptions[fi.getIndexOptions()]}:${DocValuesType[fi.getDocValuesType()]}:${fi.getDocValuesGen()}:${fi.hasNorms()}:${fi.hasVectors()}:${fi.hasPayloads()}:${fi.omitsNorms()}:` +
      "{" +
      Array.from(fi.attributes().entries())
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map(([k, v]) => k + "=" + v)
        .join(", ") +
      "}",
  );
  const sc = new Crc();
  for (let d = 0; d < maxDoc; d++) sc.add(d + " " + dumpStored(sr.document(d)));
  o.stored = sc.result();
  const fields = sr.fields();
  const names: string[] = [];
  if (fields !== null) for (const f of fields) names.push(f);
  o.fieldNames = names;
  const pc = new Crc();
  for (const f of names) pc.add(f + " " + javaJson(dumpPostingsField(fields!.terms(f)!, sr.getLiveDocs())));
  o.postings = pc.result();
  const norms: string[] = [];
  const dvs: string[] = [];
  const matrix: string[] = [];
  for (const fi of sr.getFieldInfos()) {
    const nv = sr.getNormValues(fi.name);
    if (nv === null) norms.push(fi.name + " null");
    else {
      const c = new Crc();
      for (let d = 0; d < maxDoc; d++) c.add(d + " " + nv.get(d));
      norms.push(fi.name + " " + c.result());
    }
    if (fi.getDocValuesType() !== DocValuesType.NONE) {
      dvs.push(fi.name + " " + dumpDvField(sr.getDocValuesReader()!, fi, maxDoc));
      matrix.push(
        fi.name +
          " " +
          (sr.getNumericDocValues(fi.name) !== null) +
          (sr.getBinaryDocValues(fi.name) !== null) +
          (sr.getSortedDocValues(fi.name) !== null) +
          (sr.getSortedNumericDocValues(fi.name) !== null) +
          (sr.getSortedSetDocValues(fi.name) !== null) +
          " " +
          bits(sr.getDocsWithField(fi.name), maxDoc),
      );
      const c = new Crc();
      switch (fi.getDocValuesType()) {
        case DocValuesType.NUMERIC: {
          const x = sr.getNumericDocValues(fi.name)!;
          for (let d = 0; d < maxDoc; d++) c.add(d + " " + x.get(d));
          break;
        }
        case DocValuesType.BINARY: {
          const x = sr.getBinaryDocValues(fi.name)!;
          for (let d = 0; d < maxDoc; d++) c.add(d + " " + h(x.get(d)));
          break;
        }
        case DocValuesType.SORTED: {
          const x = sr.getSortedDocValues(fi.name)!;
          for (let d = 0; d < maxDoc; d++) c.add(d + " " + x.getOrd(d) + " " + h(x.get(d)));
          break;
        }
        case DocValuesType.SORTED_NUMERIC: {
          const x = sr.getSortedNumericDocValues(fi.name)!;
          for (let d = 0; d < maxDoc; d++) {
            x.setDocument(d);
            let v = "";
            for (let i = 0; i < x.count(); i++) v += x.valueAt(i) + ",";
            c.add(d + " " + v);
          }
          break;
        }
        default: {
          const x = sr.getSortedSetDocValues(fi.name)!;
          for (let d = 0; d < maxDoc; d++) {
            x.setDocument(d);
            let v = "";
            let ord: number;
            while ((ord = x.nextOrd()) !== SortedSetDocValues.NO_MORE_ORDS) v += ord + ":" + h(x.lookupOrd(ord)) + ",";
            c.add(d + " " + v);
          }
        }
      }
      dvs.push(fi.name + " leaf " + c.result());
    }
  }
  o.norms = norms;
  o.dv = dvs;
  o.dvMatrix = matrix;
  o.dvMissing = "" + sr.getNumericDocValues("no_such_field") + sr.getDocsWithField("no_such_field") + sr.getNormValues("no_such_field");
  const tvr = sr.getTermVectorsReader();
  if (tvr === null) o.vectors = "none";
  else {
    const tc = new Crc();
    for (let d = 0; d < maxDoc; d++) tc.add(d + " " + dumpTv(tvr, d));
    o.vectors = tc.result();
    o.vector0 = maxDoc > 0 ? "" + (sr.getTermVectors(0) === null) : "-";
  }
  try {
    sr.document(maxDoc, new NoVisitor());
    o.docOOB = "ok";
  } catch (t) {
    o.docOOB = ex(t).substring(3); // "EX:" is added by the Java side as "EX:" + ex(...)
    o.docOOB = "EX:" + o.docOOB;
  }
  o.ram2 = sr.ramBytesUsed();
  return o;
}

for (const name of Object.keys(golden)) {
  test("SegmentReader end-to-end vs Java: " + name, () => {
    const dir = FSDirectory.open(root + name);
    try {
      const r = DirectoryReader.open(dir);
      try {
        const exp = golden[name] as any[];
        assert.equal(r.leaves().length, exp.length);
        for (let i = 0; i < exp.length; i++) {
          const got = leaf(r.leaves()[i]!.reader() as SegmentReader);
          assert.deepEqual(Object.keys(got), Object.keys(exp[i]));
          // SegmentDocValuesProducer keeps its producers in an identity-hash set: Java's order is arbitrary
          got.children = got.children.map(normChild).sort();
          exp[i].children = exp[i].children.map(normChild).sort();
          const bad = Object.keys(exp[i]).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(exp[i][k]));
          if (bad.length > 0) console.log("DIFF " + name + "/" + exp[i].name + ": " + bad.join(","));
          for (const k of bad) assert.deepEqual(got[k], exp[i][k], name + "/" + exp[i].name + "/" + k);
        }
      } finally {
        r.close();
      }
    } finally {
      dir.close();
    }
  });
}
