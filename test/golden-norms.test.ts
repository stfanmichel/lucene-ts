/**
 * Differential tests for the Lucene50 norms producer (all seven encodings: constant, byte array, table
 * compressed, delta compressed, indirect, patched bitset, patched table). test/golden/norms.json and
 * norms-corrupt.json were produced by the ORIGINAL Lucene 5.2.1 (tools/golden/.../GoldenNorms.java).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import "../src/index.js";
import "../src/codecs/DefaultCodecs.js";
import type { NormsProducer } from "../src/codecs/NormsProducer.js";
import type { Directory } from "../src/store/Directory.js";
import { SegmentInfos } from "../src/index/SegmentInfos.js";
import type { SegmentInfo } from "../src/index/SegmentInfo.js";
import { SegmentReadState } from "../src/index/SegmentReadState.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { IOContext } from "../src/store/IOContext.js";
import type { Accountable } from "../src/util/Accountable.js";
import { Crc } from "./postings-dump-lib.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/norms.json", import.meta.url), "utf8"));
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

function withSegment<T>(dir: Directory, si: SegmentInfo, f: (np: NormsProducer, fis: ReturnType<typeof readFis>) => T): T {
  const codec = si.getCodec()!;
  const segDir = si.getUseCompoundFile() ? codec.compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
  try {
    const fis = readFis(segDir, si);
    const np = codec.normsFormat().normsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ));
    try {
      return f(np, fis);
    } finally {
      np.close();
    }
  } finally {
    if (si.getUseCompoundFile()) segDir.close();
  }
}
function readFis(segDir: Directory, si: SegmentInfo) {
  return si.getCodec()!.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
}

const res = (a: Accountable): string => a.toString() + "|" + a.ramBytesUsed();

function dumpSegment(dir: Directory, si: SegmentInfo): any {
  return withSegment(dir, si, (np, fis) => {
    np.checkIntegrity();
    const o: any = { ram0: np.ramBytesUsed(), toString0: np.toString(), fields: {} };
    for (const fi of fis) {
      if (!fi.hasNorms()) continue;
      const nv = np.getNorms(fi);
      const c = new Crc();
      for (let d = 0; d < si.maxDoc(); d++) c.add("" + nv.get(d));
      let head = "";
      for (let d = 0; d < Math.min(20, si.maxDoc()); d++) head += nv.get(d) + " ";
      // only Accountable instances have a deterministic toString / ram (see GoldenNorms.java)
      const acc = typeof (nv as unknown as Accountable).ramBytesUsed === "function";
      o.fields[fi.name] = {
        toString: acc ? nv.toString() : "n/a",
        ram: acc ? (nv as unknown as Accountable).ramBytesUsed() : -1,
        values: c.result(),
        head,
        children: acc ? (nv as unknown as Accountable).getChildResources().map(res) : [],
      };
    }
    o.ram1 = np.ramBytesUsed();
    o.toString1 = np.toString();
    o.children = np.getChildResources().map(res);
    const mi = np.getMergeInstance();
    try {
      const c = new Crc();
      for (const fi of fis) {
        if (!fi.hasNorms()) continue;
        const nv = mi.getNorms(fi);
        for (let d = 0; d < si.maxDoc(); d++) c.add(fi.name + " " + nv.get(d));
      }
      o.merge = c.result();
      o.mergeRam = mi.ramBytesUsed();
      o.mergeToString = mi.toString();
    } finally {
      mi.close();
    }
    o.ram2 = np.ramBytesUsed();
    return o;
  });
}

// the same producers over the Lucene 4.x fixtures (Lucene40NormsReader / Lucene42NormsProducer / Lucene49NormsProducer)
const golden4x: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/norms4x.json", import.meta.url), "utf8"));
const allGolden: Record<string, any> = { ...golden, ...golden4x };

for (const index of Object.keys(allGolden)) {
  const golden = allGolden;
  test("norms producer vs Java: " + index, () => {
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

test("every norms encoding is covered by the fixtures", () => {
  const seen = new Set<string>();
  for (const ix of Object.values(golden)) for (const seg of Object.values<any>(ix)) for (const f of Object.values<any>(seg.fields)) seen.add(f.toString);
  assert.deepEqual(
    [...seen].sort(),
    ["byte array", "constant", "delta compressed", "indirect", "patched bitset", "patched table", "table compressed"],
  );
});

// ---------------------------------------------------------------------------------------------------------------
// Damaged .nvd / .nvm / .cfs files: same outcome (exception class and message) as Java.
// ---------------------------------------------------------------------------------------------------------------
const corrupt: Record<string, string> = {
  ...JSON.parse(readFileSync(new URL("./golden/norms-corrupt.json", import.meta.url), "utf8")),
  ...JSON.parse(readFileSync(new URL("./golden/norms4x-corrupt.json", import.meta.url), "utf8")),
};

function touch(path: string, check: boolean): string {
  const dir = FSDirectory.open(path);
  try {
    const sis = SegmentInfos.readLatestCommit(dir);
    const acc = new Crc();
    for (let s = 0; s < sis.size(); s++) {
      const si = sis.info(s).info;
      withSegment(dir, si, (np, fis) => {
        if (check) np.checkIntegrity();
        else {
          for (const fi of fis) {
            if (!fi.hasNorms()) continue;
            const nv = np.getNorms(fi);
            for (let d = 0; d < si.maxDoc(); d++) acc.add(fi.name + " " + nv.get(d));
          }
        }
      });
    }
    return "OK " + acc.result();
  } catch (e) {
    return "EX:" + (e as Error).constructor.name + ":" + stripResource((e as Error).message ?? null);
  } finally {
    dir.close();
  }
}

test("damaged norms files vs Java (" + Object.keys(corrupt).length + " cases)", () => {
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
      // the compound reader lists its sub-files in HashMap order in Java: compare as sets
      const sortFiles = (x: string): string =>
        x.replace(/files: \[([^\]]*)\]/g, (_m, l: string) => "files: [" + l.split(", ").sort().join(", ") + "]");
      const norm = (x: string): string =>
        sortFiles(x).replace(/\/tmp\/(goldencorrupt|tscorrupt)[A-Za-z0-9]*\/w/g, "TMP")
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
