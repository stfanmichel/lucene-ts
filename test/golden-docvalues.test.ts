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

import { dumpField, ex, stripResource, tree } from "./dv-dump-lib.js";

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

// Lucene 4.x indexes (docvalues4x.json: produced by the original 5.2.1 + backward-codecs for every index.4.* fixture,
// dvupdates.4.8.0 and moreterms.4.0.0). Segments whose format is still a "not ported yet" placeholder are skipped.
const golden4x: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/docvalues4x.json", import.meta.url), "utf8"));

const tally = { compared: 0, skipped: 0 };
function isPlaceholder(e: unknown): boolean {
  return e instanceof Error && e.constructor.name === "UnsupportedOperationException" && /not ported yet/.test(e.message);
}

for (const index of Object.keys(golden4x)) {
  test("doc values producer vs Java (4.x): " + index, () => {
    const dir = FSDirectory.open(root + index);
    try {
      const sis = SegmentInfos.readLatestCommit(dir);
      const expected = golden4x[index];
      assert.deepEqual(Object.keys(expected), Array.from({ length: sis.size() }, (_, s) => sis.info(s).info.name));
      for (let s = 0; s < sis.size(); s++) {
        const si = sis.info(s).info;
        let got: any;
        try {
          got = dumpSegment(dir, si);
        } catch (e) {
          if (isPlaceholder(e)) {
            tally.skipped++;
            continue;
          }
          throw e;
        }
        tally.compared++;
        assert.deepEqual(got, expected[si.name], index + "/" + si.name);
      }
    } finally {
      dir.close();
    }
  });
}

test("doc values 4.x: segments compared vs skipped (placeholders)", () => {
  console.log("doc values 4.x segments: compared=" + tally.compared + " skipped(not ported)=" + tally.skipped);
});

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
