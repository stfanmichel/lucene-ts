/**
 * Differential tests for SegmentInfos / SegmentInfo / SegmentCommitInfo, the Lucene50 segment-info, field-infos,
 * compound and live-docs formats. test/golden/segments.json was produced by the ORIGINAL Lucene 5.2.1
 * (tools/golden/org/apache/lucene/index/GoldenSegments.java, mode "dump") over the indexes in test/fixtures/indexes:
 * indexes written by Lucene 5.2.1 itself (gen-*) and the 5.x indexes of Lucene's backward-compatibility tests.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import "../src/index.js"; // registers the default lock factory / directory implementations
import "../src/codecs/DefaultCodecs.js";
import { DocValuesType } from "../src/index/DocValuesType.js";
import { IndexOptions } from "../src/index/IndexOptions.js";
import { SegmentInfos } from "../src/index/SegmentInfos.js";
import { FSDirectory } from "../src/store/FSDirectory.js";
import { IOContext } from "../src/store/IOContext.js";
import type { FieldInfos } from "../src/index/FieldInfos.js";

const golden: Record<string, any> = JSON.parse(readFileSync(new URL("./golden/segments.json", import.meta.url), "utf8"));
const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));

const sorted = (it: Iterable<string>): string[] => Array.from(it).sort();
// java.lang.String.compareTo order = UTF-16 code unit order = JS default sort for strings
function mapObj(m: ReadonlyMap<string, string>): Record<string, string> {
  const o: Record<string, string> = {};
  for (const k of sorted(m.keys())) o[k] = m.get(k)!;
  return o;
}
/** TreeMap.toString() */
function treeMapString(m: ReadonlyMap<string, string>): string {
  return "{" + sorted(m.keys()).map((k) => k + "=" + m.get(k)).join(", ") + "}";
}
const hex = (b: Uint8Array | null): string | null => (b === null ? null : Buffer.from(b).toString("hex"));

function fieldsOf(fis: FieldInfos): string[] {
  const out: string[] = [];
  for (const f of fis) {
    out.push(
      f.name + "#" + f.number + " tv=" + f.hasVectors() + " on=" + f.omitsNorms() + " hn=" + f.hasNorms() + " sp=" + f.hasPayloads() +
        " io=" + IndexOptions[f.getIndexOptions()] + " dv=" + DocValuesType[f.getDocValuesType()] + " gen=" + f.getDocValuesGen() +
        " attrs=" + treeMapString(f.attributes()),
    );
  }
  return out;
}

function dumpIndex(path: string): Record<string, unknown> {
  const dir = FSDirectory.open(path);
  try {
    const sis = SegmentInfos.readLatestCommit(dir);
    const segments: Record<string, unknown>[] = [];
    for (let i = 0; i < sis.size(); i++) {
      const sci = sis.info(i);
      const si = sci.info;
      const seg: Record<string, unknown> = {
        name: si.name,
        codec: si.getCodec()!.getName(),
        ver: si.getVersion().toString(),
        maxDoc: si.maxDoc(),
        cfs: si.getUseCompoundFile(),
        delCount: sci.getDelCount(),
        delGen: sci.getDelGen(),
        nextDelGen: sci.getNextDelGen(),
        fiGen: sci.getFieldInfosGen(),
        nextFiGen: sci.getNextFieldInfosGen(),
        dvGen: sci.getDocValuesGen(),
        nextDvGen: sci.getNextDocValuesGen(),
        id: hex(si.getId()),
        siFiles: sorted(si.files()),
        diag: mapObj(si.getDiagnostics()),
        attrs: mapObj(si.getAttributes()),
        fiFiles: sorted(sci.getFieldInfosFiles()),
      };
      const dvFiles: Record<string, string[]> = {};
      for (const k of Array.from(sci.getDocValuesUpdatesFiles().keys()).sort((a, b) => a - b)) {
        dvFiles[String(k)] = sorted(sci.getDocValuesUpdatesFiles().get(k)!);
      }
      seg.dvFiles = dvFiles;
      seg.sciFiles = sorted(sci.files());
      seg.sciToString = sci.toString();
      seg.sciToString3 = sci.toString(3);
      seg.siToString = si.toString(2);
      seg.sizeInBytes = sci.sizeInBytes();
      const segDir = si.getUseCompoundFile() ? si.getCodec()!.compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
      try {
        if (si.getUseCompoundFile()) {
          seg.cfs_list = sorted(segDir.listAll()).map((n) => [n, segDir.fileLength(n)]);
        }
        const fis = sci.hasFieldUpdates()
          ? si.getCodec()!.fieldInfosFormat().read(si.dir, si, sci.getFieldInfosGen().toString(36), IOContext.READONCE)
          : si.getCodec()!.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
        seg.fields = fieldsOf(fis);
        seg.fisFlags = [fis.size(), fis.hasFreq(), fis.hasProx(), fis.hasPayloads(), fis.hasOffsets(), fis.hasVectors(), fis.hasNorms(), fis.hasDocValues()].join(" ");
      } finally {
        if (si.getUseCompoundFile()) segDir.close();
      }
      if (sci.hasDeletions()) {
        const live = si.getCodec()!.liveDocsFormat().readLiveDocs(dir, sci, IOContext.READONCE);
        const bytes = new Uint8Array(live.length());
        let card = 0;
        for (let d = 0; d < live.length(); d++) {
          if (live.get(d)) {
            card++;
            bytes[d] = 1;
          }
        }
        seg.live = live.length() + ":" + card + ":" + crc32(bytes);
      }
      segments.push(seg);
    }
    return {
      file: sis.getSegmentsFileName(),
      gen: sis.getGeneration(),
      lastGen: sis.getLastGeneration(),
      version: sis.getVersion(),
      counter: sis.counter,
      id: hex(sis.getId()),
      userData: mapObj(sis.getUserData()),
      toString: sis.toString(),
      totalMaxDoc: sis.totalMaxDoc(),
      lastCommitGen: SegmentInfos.getLastCommitGeneration(dir),
      files: sorted(sis.files(true)),
      segments,
    };
  } finally {
    dir.close();
  }
}

for (const name of Object.keys(golden)) {
  test("SegmentInfos & Lucene50 metadata formats vs Java: " + name, () => {
    const g = golden[name];
    assert.equal(g.error, undefined);
    const got = dumpIndex(root + name);
    // compare section by section for readable failures
    const { segments: gs, ...gTop } = g;
    const { segments: ms, ...mTop } = got as { segments: Record<string, unknown>[] };
    assert.deepEqual(mTop, gTop);
    assert.equal(ms.length, gs.length);
    for (let i = 0; i < gs.length; i++) assert.deepEqual(ms[i], gs[i], "segment " + i);
  });
}

test("every fixture index is covered by the golden file", () => {
  assert.deepEqual(readdirSync(root).sort(), Object.keys(golden).sort());
});

test("generationFromSegmentsFileName / getLastCommitGeneration", () => {
  assert.equal(SegmentInfos.generationFromSegmentsFileName("segments"), 0);
  assert.equal(SegmentInfos.generationFromSegmentsFileName("segments_a"), 10);
  assert.equal(SegmentInfos.generationFromSegmentsFileName("segments_1z"), 71);
  assert.throws(() => SegmentInfos.generationFromSegmentsFileName("foo"), /is not a segments file/);
  assert.equal(SegmentInfos.getLastCommitGeneration(["segments_2", "segments.gen", "segments_b", "_0.cfs"]), 11);
  assert.equal(SegmentInfos.getLastCommitGeneration(["_0.cfs"]), -1);
  assert.equal(SegmentInfos.getLastCommitSegmentsFileName(["segments_2", "segments_b"]), "segments_b");
});

// ---------------------------------------------------------------------------------------------------------------
// Corrupted files: for every metadata file of some indexes a byte is flipped (xOFFSET) or the file truncated (tLEN).
// Outcome = "OK <segmentInfos.toString()>" or "EX:<class>:<message without the (resource ...) part>".
// ---------------------------------------------------------------------------------------------------------------
import { cpSync, mkdtempSync, rmSync, readFileSync as rf, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const corrupt: Record<string, string> = JSON.parse(readFileSync(new URL("./golden/segments-corrupt.json", import.meta.url), "utf8"));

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

function touch(path: string): string {
  const dir = FSDirectory.open(path);
  try {
    const sis = SegmentInfos.readLatestCommit(dir);
    for (let i = 0; i < sis.size(); i++) {
      const sci = sis.info(i);
      const si = sci.info;
      const segDir = si.getUseCompoundFile() ? si.getCodec()!.compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
      try {
        if (sci.hasFieldUpdates()) {
          si.getCodec()!.fieldInfosFormat().read(si.dir, si, sci.getFieldInfosGen().toString(36), IOContext.READONCE);
        } else {
          si.getCodec()!.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
        }
      } finally {
        if (si.getUseCompoundFile()) segDir.close();
      }
      if (sci.hasDeletions()) si.getCodec()!.liveDocsFormat().readLiveDocs(dir, sci, IOContext.READONCE);
    }
    return "OK " + sis.toString();
  } catch (e) {
    return "EX:" + (e as Error).constructor.name + ":" + stripResource((e as Error).message ?? null);
  } finally {
    dir.close();
  }
}

test("corrupted / truncated metadata files vs Java (" + Object.keys(corrupt).length + " cases)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "tscorrupt"));
  try {
    const bad: string[] = [];
    let n = 0;
    for (const key of Object.keys(corrupt)) {
      const [index, file, m] = key.split("/") as [string, string, string];
      const w = join(tmp, "w");
      rmSync(w, { recursive: true, force: true });
      cpSync(root + index, w, { recursive: true });
      const data = rf(join(w, file));
      const v = Number(m.substring(1));
      const out = m[0] === "x" ? (() => { data[v]! ^= 0x55; return data; })() : data.subarray(0, v);
      writeFileSync(join(w, file), out);
      // paths of the scratch directories differ (Java's was /tmp/goldencorruptNNN/w)
      const norm = (x: string): string => x.replace(/\/tmp\/(goldencorrupt|tscorrupt)[A-Za-z0-9]*\/w/g, "TMP").replace("EX:AssertionError:null", "EX:AssertionError:") // Java assertions have a null message
        .replace(/files: \[([^\]]*)\]/g, (_m, l: string) => "files: [" + l.split(", ").sort().join(", ") + "]"); // Java prints its HashMap order
      const got = norm(touch(w));
      n++;
      if (got !== norm(corrupt[key]!)) bad.push(key + "\n  java: " + corrupt[key] + "\n  ts:   " + got);
    }
    assert.equal(bad.length, 0, bad.length + " of " + n + " differ:\n" + bad.slice(0, 8).join("\n"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Write path: re-writing what was read and reading it back gives the same content (.si, .fnm, segments_N); .liv is
// byte-identical to what Lucene 5.2.1 wrote.
// ---------------------------------------------------------------------------------------------------------------
import { RAMDirectory } from "../src/store/RAMDirectory.js";
import { Codec } from "../src/codecs/Codec.js";

function loadRam(path: string): RAMDirectory {
  const ram = new RAMDirectory();
  for (const f of readdirSync(path)) {
    const out = ram.createOutput(f, IOContext.DEFAULT);
    const data = readFileSync(join(path, f));
    out.writeBytes(data, 0, data.length);
    out.close();
  }
  return ram;
}
function bytesOf(dir: RAMDirectory, name: string): Buffer {
  const inp = dir.openInput(name, IOContext.READONCE);
  const b = new Uint8Array(inp.length());
  inp.readBytes(b, 0, b.length);
  inp.close();
  return Buffer.from(b);
}

for (const name of ["gen-cfs", "gen-nocfs-deletes", "gen-dvupdates", "gen-merged", "index.5.2.0-nocfs", "index.5.0.0-cfs"]) {
  test("write path reproduces the Java bytes: " + name, () => {
    const ram = loadRam(root + name);
    const out = new RAMDirectory();
    const sis = SegmentInfos.readLatestCommit(ram);
    for (let i = 0; i < sis.size(); i++) {
      const sci = sis.info(i);
      const si = sci.info;
      const codec = si.getCodec()!;
      // segment info: needs a fresh SegmentInfo whose files() are known; re-add the .si like Lucene50SegmentInfoFormat.write does
      const si2 = new (si.constructor as typeof import("../src/index/SegmentInfo.js").SegmentInfo)(
        out, si.getVersion(), si.name, si.maxDoc(), si.getUseCompoundFile(), codec, si.getDiagnostics(), si.getId(), si.getAttributes(),
      );
      si2.setFiles(Array.from(si.files()).filter((f) => !f.endsWith(".si")));
      codec.segmentInfoFormat().write(out, si2, IOContext.DEFAULT);
      // (the bytes can differ from Java's: Java wrote the diagnostics HashMap in hash order, a re-read map is sorted)
      const si3 = codec.segmentInfoFormat().read(out, si.name, si.getId()!, IOContext.READONCE);
      assert.equal(si3.maxDoc(), si.maxDoc());
      assert.equal(si3.getUseCompoundFile(), si.getUseCompoundFile());
      assert.equal(si3.getVersion().toString(), si.getVersion().toString());
      assert.deepEqual(mapObj(si3.getDiagnostics()), mapObj(si.getDiagnostics()));
      assert.deepEqual(mapObj(si3.getAttributes()), mapObj(si.getAttributes()));
      assert.deepEqual(sorted(si3.files()), sorted(si.files()));
      if (!sci.hasFieldUpdates()) {
        const segDir = si.getUseCompoundFile() ? codec.compoundFormat().getCompoundReader(ram, si, IOContext.READONCE) : ram;
        const fis = codec.fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
        const fnm = si.name + ".fnm";
        codec.fieldInfosFormat().write(out, si, "", fis, IOContext.DEFAULT);
        if (si.getUseCompoundFile()) {
                    segDir.close();
        }
        assert.deepEqual(fieldsOf(codec.fieldInfosFormat().read(out, si, "", IOContext.READONCE)), fieldsOf(fis), fnm);
      }
      if (sci.hasDeletions()) {
        const live = codec.liveDocsFormat().readLiveDocs(ram, sci, IOContext.READONCE);
        const sciC = sci.clone();
        // writeLiveDocs writes generation getNextDelGen(): make it the current one
        sciC.setNextWriteDelGen(sci.getDelGen());
        codec.liveDocsFormat().writeLiveDocs(codec.liveDocsFormat().newLiveDocsFrom(live), out, sciC, 0, IOContext.DEFAULT);
        const liv = si.name + "_" + sci.getDelGen().toString(36) + ".liv";
        assert.deepEqual(bytesOf(out, liv), bytesOf(ram, liv), liv);
      }
    }
    // segments_N: commit a clone to a directory that holds the same segment files; re-read; same content
    const sis2 = sis.clone();
    const target = loadRam(root + name);
    // clone's SegmentInfos refer to `ram` as their directory: the write asserts si.dir === directory
    sis2.commit(ram);
    const again = SegmentInfos.readLatestCommit(ram);
    assert.equal(again.getGeneration(), sis.getGeneration() + 1);
    assert.equal(again.size(), sis.size());
    assert.equal(again.counter, sis.counter);
    assert.equal(again.version, sis.version);
    assert.deepEqual(mapObj(again.getUserData()), mapObj(sis.getUserData()));
    for (let i = 0; i < sis.size(); i++) {
      assert.equal(again.info(i).toString(), sis.info(i).toString());
      assert.deepEqual(sorted(again.info(i).files()), sorted(sis.info(i).files()));
    }
    assert.notDeepEqual(again.getId(), sis.getId()); // a fresh random id per commit
    void target;
  });
}

test("Codec registry", () => {
  assert.ok(Codec.availableCodecs().has("Lucene50"));
  assert.equal(Codec.forName("Lucene50").getName(), "Lucene50");
  assert.equal(Codec.getDefault().getName(), "Lucene50");
  assert.throws(() => Codec.forName("Nope"), /An SPI class of type org.apache.lucene.codecs.Codec with name 'Nope' does not exist\./);
});

test("Lucene50CompoundFormat.write then getCompoundReader gives back every file", () => {
  const ram = loadRam(root + "gen-nocfs-deletes");
  const sis = SegmentInfos.readLatestCommit(ram);
  for (let i = 0; i < sis.size(); i++) {
    const si = sis.info(i).info;
    const codec = si.getCodec()!;
    const files = Array.from(si.files()).filter((f) => !f.endsWith(".si"));
    const si2 = new (si.constructor as typeof import("../src/index/SegmentInfo.js").SegmentInfo)(
      ram, si.getVersion(), si.name, si.maxDoc(), true, codec, si.getDiagnostics(), si.getId(), si.getAttributes(),
    );
    si2.setFiles(files);
    codec.compoundFormat().write(ram, si2, IOContext.DEFAULT);
    const cr = codec.compoundFormat().getCompoundReader(ram, si2, IOContext.READONCE);
    try {
      assert.deepEqual(sorted(cr.listAll()), sorted(files));
      for (const f of files) {
        assert.equal(cr.fileLength(f), ram.fileLength(f));
        const a = cr.openInput(f, IOContext.READONCE);
        const b = new Uint8Array(a.length());
        a.readBytes(b, 0, b.length);
        a.close();
        assert.deepEqual(Buffer.from(b), bytesOf(ram, f), f);
      }
      assert.throws(() => cr.openInput(si.name + ".nope", IOContext.READONCE), /No sub-file with id \.nope found \(fileName=_\d+\.nope files: \[/);
      assert.throws(() => cr.fileLength(si.name + ".nope"), /_\d+\.nope/);
      assert.throws(() => cr.deleteFile("x"));
    } finally {
      cr.close();
    }
  }
});
