/**
 * Differential tests for the stored fields read path (CompressingStoredFieldsReader/IndexReader, LZ4 and DEFLATE
 * decompression, Lucene50StoredFieldsFormat, the document package). test/golden/storedfields.json was produced by the
 * ORIGINAL Lucene 5.2.1 (tools/golden/org/apache/lucene/index/GoldenStoredFields.java) over the indexes in
 * test/fixtures/indexes: stored-fast / stored-high are written by Lucene 5.2.1 with BEST_SPEED / BEST_COMPRESSION and
 * hold big values (multi-chunk and sliced documents), every stored type, empty documents.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import { DocumentStoredFieldVisitor } from "../src/document/DocumentStoredFieldVisitor.js";
import type { Document } from "../src/document/Document.js";
import { StoredFieldVisitor, StoredFieldVisitorStatus } from "../src/index/StoredFieldVisitor.js";
import type { FieldInfo } from "../src/index/FieldInfo.js";
import { SegmentInfos } from "../src/index/SegmentInfos.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { IOContext } from "../src/store/IOContext.js";
import { Float, Double } from "../src/util/JavaNumbers.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/storedfields.json", import.meta.url), "utf8"));
const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));

const utf8 = (s: string): Uint8Array => Buffer.from(s, "utf8");
const digest = (b: Uint8Array): string => "d" + b.length + ":" + crc32(b);

/** GoldenSegments.js */
function js(s: string): string {
  let o = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) o += '\\"';
    else if (c === 0x5c) o += "\\\\";
    else if (c < 0x20 || c > 0x7e) o += "\\u" + c.toString(16).padStart(4, "0");
    else o += s[i];
  }
  return o + '"';
}

function dumpDoc(d: Document): string {
  const parts: string[] = [];
  for (const f of d) {
    let kind: string;
    let v: string;
    const bv = f.binaryValue();
    const nv = f.numericValue();
    if (bv !== null) {
      kind = "BytesRef";
      v = digest(bv.bytes.subarray(bv.offset, bv.offset + bv.length));
    } else if (nv !== null) {
      kind = nv.simpleName();
      v = nv.toString() + "|" + f.stringValue();
    } else {
      kind = "String";
      const sv = f.stringValue()!;
      v = sv.length <= 40 ? sv : digest(utf8(sv));
    }
    parts.push(js(f.name() + "|" + kind + "|" + f.fieldType() + "|" + (f.boost() === 1 ? "1.0" : String(f.boost())) + "|" + v));
  }
  return "[" + parts.join(",") + "]";
}

class SkipStopVisitor extends StoredFieldVisitor {
  log = "";
  private seen = 0;
  constructor(private readonly stop: number) {
    super();
  }
  needsField(fi: FieldInfo): StoredFieldVisitorStatus {
    const n = this.seen++;
    if (n >= this.stop) return StoredFieldVisitorStatus.STOP;
    return n % 2 === 1 ? StoredFieldVisitorStatus.NO : StoredFieldVisitorStatus.YES;
  }
  override binaryField(fi: FieldInfo, v: Uint8Array): void {
    this.log += "B:" + fi.name + ":" + digest(v) + ";";
  }
  override stringField(fi: FieldInfo, v: Uint8Array): void {
    this.log += "S:" + fi.name + ":" + digest(v) + ";";
  }
  override intField(fi: FieldInfo, v: number): void {
    this.log += "I:" + fi.name + ":" + v + ";";
  }
  override longField(fi: FieldInfo, v: bigint): void {
    this.log += "L:" + fi.name + ":" + v + ";";
  }
  override floatField(fi: FieldInfo, v: number): void {
    this.log += "F:" + fi.name + ":" + Float.floatToRawIntBits(v) + ";";
  }
  override doubleField(fi: FieldInfo, v: number): void {
    this.log += "D:" + fi.name + ":" + Double.doubleToRawLongBits(v) + ";";
  }
}

const docDigest = (d: Document): string => digest(utf8(dumpDoc(d)));

function dumpIndex(path: string): Record<string, any> {
  const dir = FSDirectory.open(path);
  try {
    const sis = SegmentInfos.readLatestCommit(dir);
    const out: Record<string, any> = {};
    for (let s = 0; s < sis.size(); s++) {
      const si = sis.info(s).info;
      const codec = si.getCodec()!;
      const segDir = si.getUseCompoundFile() ? codec.compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
      try {
        const fis = codec.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
        const r = codec.storedFieldsFormat().fieldsReader(segDir, si, fis, IOContext.READ);
        try {
          r.checkIntegrity();
          const seg: Record<string, any> = {};
          seg.reader = r.toString();
          seg.ram = r.ramBytesUsed();
          seg.children = r.getChildResources().length;
          const max = si.maxDoc();
          const docs: string[] = [];
          for (let d = 0; d < max; d++) {
            const v = new DocumentStoredFieldVisitor();
            r.visitDocument(d, v);
            docs.push(JSON.parse(dumpDoc(v.getDocument())));
          }
          seg.docs = docs;
          const subset: unknown[] = [];
          for (let d = max - 1; d >= 0; d -= 3) {
            const v = new DocumentStoredFieldVisitor(["int", "long", "id"]);
            r.visitDocument(d, v);
            subset.push(JSON.parse(dumpDoc(v.getDocument())));
          }
          seg.subset = subset;
          const skipstop: string[] = [];
          for (let d = 0; d < max; d += 2) {
            const v = new SkipStopVisitor((d % 5) + 1);
            r.visitDocument(d, v);
            skipstop.push(v.log);
          }
          seg.skipstop = skipstop;
          const m = r.getMergeInstance();
          const merge: string[] = [];
          try {
            for (let d = 0; d < max; d++) {
              const v = new DocumentStoredFieldVisitor();
              m.visitDocument(d, v);
              merge.push(digest(utf8(dumpDoc(v.getDocument()))));
            }
          } finally {
            if (m !== r) m.close(); // old codecs return the reader itself
          }
          seg.merge = merge;
          const c = r.clone();
          const clone: string[] = [];
          try {
            for (let d = max - 1; d >= 0; d--) {
              const v = new DocumentStoredFieldVisitor();
              c.visitDocument(d, v);
              clone.push(digest(utf8(dumpDoc(v.getDocument()))));
            }
          } finally {
            c.close();
          }
          seg.clone = clone;
          out[si.name] = seg;
        } finally {
          r.close();
        }
      } finally {
        if (si.getUseCompoundFile()) segDir.close();
      }
    }
    return out;
  } finally {
    dir.close();
  }
}

for (const name of readdirSync(root).sort()) {
  test("stored fields: " + name, () => {
    const exp = golden[name];
    assert.ok(exp, "no golden for " + name);
    const got = dumpIndex(root + name);
    // comparing segment by segment keeps failures readable
    assert.deepEqual(Object.keys(got), Object.keys(exp));
    for (const seg of Object.keys(exp)) {
      for (const key of ["reader", "children", "docs", "subset", "skipstop", "merge", "clone", "ram"]) {
        const e = key === "docs" || key === "subset" ? exp[seg][key].map((x: string[]) => x) : exp[seg][key];
        assert.deepEqual(got[seg][key], e, name + "/" + seg + "/" + key);
      }
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Damaged .fdt / .fdx / .cfs files: same outcome (exception class and message) as Java, reading every document
// and, separately, checking integrity.
// ---------------------------------------------------------------------------------------------------------------
const corrupt: Record<string, string> = JSON.parse(readFileSync(new URL("./golden/storedfields-corrupt.json", import.meta.url), "utf8"));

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
    let acc = "";
    for (let s = 0; s < sis.size(); s++) {
      const si = sis.info(s).info;
      const codec = si.getCodec()!;
      const segDir = si.getUseCompoundFile() ? codec.compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
      try {
        const fis = codec.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
        const r = codec.storedFieldsFormat().fieldsReader(segDir, si, fis, IOContext.READ);
        try {
          if (check) {
            r.checkIntegrity();
          } else {
            for (let d = 0; d < si.maxDoc(); d++) {
              const v = new DocumentStoredFieldVisitor();
              r.visitDocument(d, v);
              acc += docDigest(v.getDocument()) + ",";
            }
          }
        } finally {
          r.close();
        }
      } finally {
        if (si.getUseCompoundFile()) segDir.close();
      }
    }
    return "OK " + digest(utf8(acc));
  } catch (e) {
    return "EX:" + (e as Error).constructor.name + ":" + stripResource((e as Error).message ?? null);
  } finally {
    dir.close();
  }
}

test("damaged stored fields files vs Java (" + Object.keys(corrupt).length + " cases)", () => {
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
