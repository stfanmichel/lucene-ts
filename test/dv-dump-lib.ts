/** Shared dump of a DocValuesProducer, mirrors GoldenDocValues.dumpField (Java). */
import type { DocValuesProducer } from "../src/codecs/DocValuesProducer.js";
import { DocValues } from "../src/index/DocValues.js";
import { DocValuesType } from "../src/index/DocValuesType.js";
import type { FieldInfo } from "../src/index/FieldInfo.js";
import { RandomAccessOrds } from "../src/index/RandomAccessOrds.js";
import { SortedSetDocValues } from "../src/index/SortedSetDocValues.js";
import { TermsEnumSeekStatus } from "../src/index/TermsEnum.js";
import type { TermsEnum } from "../src/index/TermsEnum.js";
import type { Accountable } from "../src/util/Accountable.js";
import type { Bits } from "../src/util/Bits.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { Crc, h } from "./postings-dump-lib.js";

export function stripResource(m: string | null): string {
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

export const ex = (t: unknown): string => {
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
  try {
    c.add("totalTermFreq=" + te.totalTermFreq());
  } catch (x) {
    c.add("totalTermFreq " + ex(x));
  }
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
export function dumpField(p: DocValuesProducer, fi: FieldInfo, maxDoc: number): string {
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

export function tree(a: Accountable, depth: number): string {
  let sb = a.toString() + "|" + a.ramBytesUsed();
  if (depth > 0) {
    const cs = a.getChildResources();
    if (cs.length > 0) sb += "{" + cs.map((c) => tree(c, depth - 1)).join(";") + "}";
  }
  return sb;
}

