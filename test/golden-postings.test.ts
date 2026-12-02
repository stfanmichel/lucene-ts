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
const root = fileURLToPath(new URL("./fixtures/indexes/", import.meta.url));

const NO_MORE = DocIdSetIterator.NO_MORE_DOCS;
const FLAGS = [PostingsEnum.NONE, PostingsEnum.FREQS, PostingsEnum.POSITIONS, PostingsEnum.OFFSETS, PostingsEnum.PAYLOADS, PostingsEnum.ALL];
const FLAG_NAMES = ["NONE", "FREQS", "POSITIONS", "OFFSETS", "PAYLOADS", "ALL"];
const SeekStatus = ["END", "FOUND", "NOT_FOUND"]; // Java enum names, in TermsEnum.SeekStatus order

const hex = (b: Uint8Array): string => Buffer.from(b).toString("hex");
const h = (b: BytesRef | null): string => (b === null ? "null" : hex(b.bytes.subarray(b.offset, b.offset + b.length)));

class Crc {
  private crc = 0;
  n = 0;
  add(s: string): void {
    this.crc = crc32(Buffer.from(s + "\n", "utf8"), this.crc);
    this.n++;
  }
  result(): string {
    return this.n + ":" + this.crc;
  }
}

function drain(pe: PostingsEnum, flags: number, crc: Crc, positions: boolean, maxDocs: number): void {
  let d: number;
  let count = 0;
  while ((d = pe.nextDoc()) !== NO_MORE) {
    let s = String(d);
    if (PostingsEnum.featureRequested(flags, PostingsEnum.FREQS)) {
      const freq = pe.freq();
      s += " f" + freq;
      if (positions) {
        for (let k = 0; k < freq; k++) {
          s += " p" + pe.nextPosition();
          if (PostingsEnum.featureRequested(flags, PostingsEnum.OFFSETS)) s += " o" + pe.startOffset() + "-" + pe.endOffset();
          if (PostingsEnum.featureRequested(flags, PostingsEnum.PAYLOADS)) {
            const p = pe.getPayload();
            s += " y" + (p === null ? "-" : h(p));
          }
        }
      }
    }
    crc.add(s);
    if (++count >= maxDocs) break;
  }
  crc.add("end " + pe.docID());
}

// java.util.Random-free: the seek targets come out of the same shuffle in Java, so they are listed in the golden
// "seeks" CRC only; we reproduce the shuffle with the same LCG (java.util.Random, seed 99).
class JavaRandom {
  private seed: bigint;
  constructor(seed: number) {
    this.seed = (BigInt(seed) ^ 0x5deece66dn) & ((1n << 48n) - 1n);
  }
  next(bits: number): number {
    this.seed = (this.seed * 0x5deece66dn + 0xbn) & ((1n << 48n) - 1n);
    return Number(BigInt.asIntN(32, this.seed >> BigInt(48 - bits)));
  }
  nextInt(bound: number): number {
    let r = this.next(31);
    const m = bound - 1;
    if ((bound & m) === 0) return Number((BigInt(bound) * BigInt(r)) >> 31n);
    for (let u = r; u - (r = u % bound) + m < 0 || u - r + m > 0x7fffffff; u = this.next(31));
    return r;
  }
}

/** java.util.Collections.shuffle(list, rnd) */
function shuffle<T>(list: T[], rnd: JavaRandom): void {
  for (let i = list.length; i > 1; i--) {
    const j = rnd.nextInt(i);
    const t = list[i - 1];
    list[i - 1] = list[j];
    list[j] = t;
  }
}

function dumpField(terms: Terms, live: Bits | null): Record<string, any> {
  const out: any = {};
  const fr = terms as FieldReader;
  out.size = terms.size();
  out.sumDocFreq = terms.getSumDocFreq();
  out.sumTTF = terms.getSumTotalTermFreq();
  out.docCount = terms.getDocCount();
  out.hasFreqs = terms.hasFreqs();
  out.hasOffsets = terms.hasOffsets();
  out.hasPositions = terms.hasPositions();
  out.hasPayloads = terms.hasPayloads();
  out.min = h(terms.getMin());
  out.max = h(terms.getMax());
  out.ram = fr.ramBytesUsed();
  out.toString = String(terms);
  out.stats = String(fr.getStats());

  let te = terms.iterator();
  const termCrc = new Crc();
  const flagCrc = FLAGS.map(() => new Crc());
  const liveCrc = new Crc();
  const advCrc = new Crc();
  const samples: string[] = [];
  const all: BytesRef[] = [];
  const reuse: (PostingsEnum | null)[] = FLAGS.map(() => null);
  let liveReuse: PostingsEnum | null = null;
  let t: BytesRef | null;
  let idx = 0;
  while ((t = te.next()) !== null) {
    all.push(BytesRef.deepCopyOf(t));
    termCrc.add(h(t) + " " + te.docFreq() + " " + te.totalTermFreq());
    for (let f = 0; f < FLAGS.length; f++) {
      const pe = te.postings(null, reuse[f], FLAGS[f])!;
      reuse[f] = pe;
      const pos = terms.hasPositions() && PostingsEnum.featureRequested(FLAGS[f], PostingsEnum.POSITIONS);
      const c = new Crc();
      drain(pe, FLAGS[f], c, pos, Number.MAX_SAFE_INTEGER);
      flagCrc[f].add(h(t) + " " + c.result());
      if (idx % 61 === 0 && f === FLAGS.length - 1) samples.push(h(t) + ":" + te.docFreq() + ":" + te.totalTermFreq() + ":" + c.result());
    }
    if (live !== null) {
      liveReuse = te.postings(live, liveReuse, PostingsEnum.ALL)!;
      const c = new Crc();
      drain(liveReuse, PostingsEnum.ALL, c, terms.hasPositions(), Number.MAX_SAFE_INTEGER);
      liveCrc.add(h(t) + " " + c.result());
    }
    const def = te.postings(null, null)!;
    const c2 = new Crc();
    drain(def, PostingsEnum.FREQS, c2, false, Number.MAX_SAFE_INTEGER);
    liveCrc.add("def " + c2.result());
    idx++;
  }
  out.terms = termCrc.result();
  out.flags = Object.fromEntries(FLAG_NAMES.map((n, i) => [n, flagCrc[i].result()]));
  out.live = liveCrc.result();
  out.samples = samples;

  te = terms.iterator();
  let ti = 0;
  for (const term of all) {
    if (!te.seekExact(term)) throw new Error("seekExact failed for " + h(term));
    const df = te.docFreq();
    if (df > 1 && (df > 100 || ti % 9 === 0)) {
      for (const stride of [1, 7, 130, 400]) {
        for (let mode = 0; mode < 3; mode++) {
          const flags = mode === 0 ? PostingsEnum.FREQS : mode === 1 ? PostingsEnum.POSITIONS : PostingsEnum.ALL;
          const pe = te.postings(mode === 2 ? live : null, null, flags)!;
          const c = new Crc();
          let target = 0;
          let d: number;
          let steps = 0;
          while (steps++ < 80) {
            target += stride;
            d = pe.advance(target);
            let s = "a" + target + "=" + d;
            if (d === NO_MORE) {
              c.add(s);
              break;
            }
            if (mode > 0 && terms.hasPositions()) {
              const fr2 = pe.freq();
              s += " f" + fr2;
              const upto = d % 3 === 0 ? fr2 : Math.min(fr2, 1 + (d % 2));
              for (let k = 0; k < upto; k++) {
                s += " p" + pe.nextPosition();
                if (mode === 2) {
                  s += " o" + pe.startOffset() + "-" + pe.endOffset();
                  const p = pe.getPayload();
                  s += " y" + (p === null ? "-" : h(p));
                }
              }
            } else if (mode === 0) {
              s += " f" + pe.freq();
            }
            c.add(s);
            target = d;
            if (steps % 5 === 0) {
              d = pe.nextDoc();
              c.add("n=" + d);
              if (d === NO_MORE) break;
              target = d;
            }
          }
          advCrc.add(h(term) + " s" + stride + " m" + mode + " " + c.result());
        }
      }
    }
    ti++;
  }
  out.advance = advCrc.result();

  // seeks
  te = terms.iterator();
  const seekCrc = new Crc();
  const rnd = new JavaRandom(99);
  const targets: BytesRef[] = [];
  const step = Math.max(1, Math.floor(all.length / 400));
  for (let i = 0; i < all.length; i += step) {
    const b = all[i];
    const raw = b.bytes.slice(b.offset, b.offset + b.length);
    targets.push(b);
    const plus = new Uint8Array(raw.length + 1);
    plus.set(raw);
    targets.push(new BytesRef(plus));
    if (b.length > 1) targets.push(new BytesRef(raw.slice(0, raw.length - 1)));
    const minus = raw.slice();
    if (minus[minus.length - 1] > 0) {
      minus[minus.length - 1]--;
      targets.push(new BytesRef(minus));
    }
  }
  targets.push(new BytesRef(""));
  targets.push(new BytesRef(new Uint8Array([0xff, 0xff])));
  targets.push(new BytesRef("common"));
  targets.push(new BytesRef("single"));
  targets.push(new BytesRef("zzzz"));
  shuffle(targets, rnd);
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    let res: string;
    if (i % 3 === 0) {
      const found = te.seekExact(target);
      res = "E " + h(target) + " " + found;
      if (found) res += " " + te.docFreq();
    } else {
      const st = te.seekCeil(target);
      res = "C " + h(target) + " " + SeekStatus[st];
      if (st !== TermsEnum.SeekStatus.END) {
        res += " " + h(te.term()) + " " + te.docFreq();
        if (i % 2 === 0) res += " next=" + h(te.next());
      }
    }
    if (process.env.SEEKLOG) console.error("f_docs " + res);
    seekCrc.add(res);
  }
  out.seeks = seekCrc.result();

  // term states
  const tsCrc = new Crc();
  const te2 = terms.iterator();
  const tstep = Math.max(1, Math.floor(all.length / 150));
  for (let i = 0; i < all.length; i += tstep) {
    te.seekExact(all[i]);
    const st = te.termState();
    te2.seekExact(all[i], st);
    const pe = te2.postings(null, null, PostingsEnum.ALL)!;
    const c = new Crc();
    drain(pe, PostingsEnum.ALL, c, terms.hasPositions(), 50);
    tsCrc.add(h(all[i]) + " " + st + " " + te2.docFreq() + " " + c.result());
    tsCrc.add("next " + h(te2.next()));
  }
  out.termStates = tsCrc.result();
  return out;
}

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

for (const name of ["postings-cfs", "postings-nocfs"]) {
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
