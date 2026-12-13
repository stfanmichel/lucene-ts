/** Shared helpers of the postings / reader differential tests (mirror GoldenPostings.java). */
import { crc32 } from "node:zlib";
import { FieldReader } from "../src/codecs/blocktree/FieldReader.js";
import { Lucene40FieldReader } from "../src/codecs/blocktree/Lucene40FieldReader.js";
import { PostingsEnum } from "../src/index/PostingsEnum.js";
import type { Terms } from "../src/index/Terms.js";
import { TermsEnum } from "../src/index/TermsEnum.js";
import { DocIdSetIterator } from "../src/search/DocIdSetIterator.js";
import type { Bits } from "../src/util/Bits.js";
import { BytesRef } from "../src/util/BytesRef.js";

const NO_MORE = DocIdSetIterator.NO_MORE_DOCS;
const FLAGS = [PostingsEnum.NONE, PostingsEnum.FREQS, PostingsEnum.POSITIONS, PostingsEnum.OFFSETS, PostingsEnum.PAYLOADS, PostingsEnum.ALL];
const FLAG_NAMES = ["NONE", "FREQS", "POSITIONS", "OFFSETS", "PAYLOADS", "ALL"];
const SeekStatus = ["END", "FOUND", "NOT_FOUND"]; // Java enum names, in TermsEnum.SeekStatus order

export const hex = (b: Uint8Array): string => Buffer.from(b).toString("hex");
export const h = (b: BytesRef | null): string => (b === null ? "null" : hex(b.bytes.subarray(b.offset, b.offset + b.length)));

export class Crc {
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

export function drain(pe: PostingsEnum, flags: number, crc: Crc, positions: boolean, maxDocs: number): void {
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

export function dumpField(terms: Terms, live: Bits | null): Record<string, any> {
  const out: any = {};
  const fr = terms as FieldReader | Lucene40FieldReader;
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
  const single = terms instanceof FieldReader || terms instanceof Lucene40FieldReader;
  if (single) {
    out.ram = fr.ramBytesUsed();
    out.toString = String(terms);
    out.stats = String(fr.getStats());
  }

  let te = terms.iterator();
  const termCrc = new Crc();
  const flagCrc = FLAGS.map(() => new Crc());
  const liveCrc = new Crc();
  const wrapCrc = new Crc();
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
    if (live !== null && !single) {
      const lv = live;
      const wrapped: Bits = { get: (i: number) => lv.get(i), length: () => lv.length() };
      const we = te.postings(wrapped, null, PostingsEnum.ALL)!;
      const c = new Crc();
      drain(we, PostingsEnum.ALL, c, terms.hasPositions(), Number.MAX_SAFE_INTEGER);
      wrapCrc.add(h(t) + " " + c.result());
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
  if (!single) out.liveWrapped = wrapCrc.result();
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
    if (((minus[minus.length - 1]! << 24) >> 24) > 0) { // Java bytes are signed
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
  if (!single) return out;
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

