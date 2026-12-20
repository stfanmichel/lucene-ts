/** Shared dump of term vectors, mirrors GoldenVectors.dumpDoc (Java). */
import type { TermVectorsReader } from "../src/codecs/TermVectorsReader.js";
import type { Fields } from "../src/index/Fields.js";
import { PostingsEnum } from "../src/index/PostingsEnum.js";
import { TermsEnumSeekStatus } from "../src/index/TermsEnum.js";
import type { Accountable } from "../src/util/Accountable.js";
import { Bits } from "../src/util/Bits.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { Crc, h } from "./postings-dump-lib.js";
import { ex } from "./dv-dump-lib.js";

const NO_MORE_DOCS = 2147483647;

export function dumpPostings(pe: PostingsEnum | null, c: Crc, prefix: string, misuse: boolean): void {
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
    try {
      const p = pe.nextPosition();
      c.add(prefix + " p" + i + "=" + p + " so=" + pe.startOffset() + " eo=" + pe.endOffset() + " pl=" + h(pe.getPayload()));
    } catch (x) {
      // Lucene40: AssertionError when the misuse probe above already consumed the only position
      c.add(prefix + " p" + i + " " + ex(x));
      break;
    }
  }
  if (misuse) {
    try { pe.nextPosition(); c.add(prefix + " pos-past ok"); } catch (x) { c.add(prefix + " pos-past " + ex(x)); }
  }
  c.add(prefix + " next=" + pe.nextDoc() + " docID=" + pe.docID());
  if (misuse) {
    try { pe.freq(); c.add(prefix + " freq-after ok"); } catch (x) { c.add(prefix + " freq-after " + ex(x)); }
  }
}

export function dumpDoc(r: TermVectorsReader, doc: number): string {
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

export function tree(a: Accountable, depth: number): string {
  let sb = a.toString() + "|" + a.ramBytesUsed();
  if (depth > 0) {
    const cs = a.getChildResources();
    if (cs.length > 0) sb += "{" + cs.map((c) => tree(c, depth - 1)).join(";") + "}";
  }
  return sb;
}
