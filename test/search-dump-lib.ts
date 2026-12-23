/** TypeScript counterpart of tools/golden/.../GoldenSearch.java: the same queries run through the TS IndexSearcher. */
import { DirectoryReader } from "../src/index/DirectoryReader.js";
import type { IndexReader } from "../src/index/IndexReader.js";
import { MultiFields } from "../src/index/MultiFields.js";
import { Term } from "../src/index/Term.js";
import { BM25Similarity } from "../src/search/similarities/BM25Similarity.js";
import { DefaultSimilarity } from "../src/search/similarities/DefaultSimilarity.js";
import type { Similarity } from "../src/search/similarities/Similarity.js";
import { IndexSearcher } from "../src/search/IndexSearcher.js";
import { MatchAllDocsQuery } from "../src/search/MatchAllDocsQuery.js";
import type { Query } from "../src/search/Query.js";
import { BooleanQuery } from "../src/search/BooleanQuery.js";
import { Occur } from "../src/search/BooleanClause.js";
import { DocIdSetIterator } from "../src/search/DocIdSetIterator.js";
import { PhraseQuery } from "../src/search/PhraseQuery.js";
import { PostingsEnum } from "../src/index/PostingsEnum.js";
import { TermQuery } from "../src/search/TermQuery.js";
import { TopDocs } from "../src/search/TopDocs.js";
import { TopScoreDocCollector } from "../src/search/TopScoreDocCollector.js";
import { TotalHitCountCollector } from "../src/search/TotalHitCountCollector.js";
import type { Directory } from "../src/store/Directory.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { Float } from "../src/util/JavaNumbers.js";
import { stripResource } from "./dv-dump-lib.js";
import { crc32 } from "node:zlib";
import { NumericRangeQuery } from "../src/search/NumericRangeQuery.js";
import { NumericUtils } from "../src/util/NumericUtils.js";
import { FuzzyQuery } from "../src/search/FuzzyQuery.js";
import { MultiTermQuery } from "../src/search/MultiTermQuery.js";
import { PrefixQuery } from "../src/search/PrefixQuery.js";
import { RegexpQuery } from "../src/search/RegexpQuery.js";
import { TermRangeQuery } from "../src/search/TermRangeQuery.js";
import { WildcardQuery } from "../src/search/WildcardQuery.js";
import { LevenshteinAutomata } from "../src/util/automaton/LevenshteinAutomata.js";
import { RegExp as LuceneRegExp } from "../src/util/automaton/RegExp.js";
import { javaStringHashCode } from "../src/util/JavaNumbers.js";
import type { RewriteMethod } from "../src/search/RewriteMethod.js";

const FULL = process.env["SEARCH_FULL"] !== undefined;

/** long values are replaced by "H:length:crc32", as in GoldenSearch.sh */
function sh(s: string): string {
  if (FULL || s.length <= 160) return s;
  return "H:" + s.length + ":" + crc32(Buffer.from(s, "utf8"));
}

export const ex = (t: unknown): string => (t as Error).constructor.name + ":" + stripResource((t as Error).message ?? null);

const bits = (f: number): string => (Float.floatToIntBits(f) >>> 0).toString(16);

function hits(td: TopDocs): string {
  let sb = "total=" + td.totalHits + " max=" + bits(td.getMaxScore()) + " hits=[";
  for (let i = 0; i < td.scoreDocs.length; i++) {
    if (i > 0) sb += ",";
    sb += td.scoreDocs[i]!.doc + ":" + bits(td.scoreDocs[i]!.score);
  }
  return sb + "]";
}

const tryOp = (op: () => string): string => {
  try {
    return op();
  } catch (t) {
    return "EX:" + ex(t);
  }
};

function runQuery(s: IndexSearcher, key: string, q: Query, out: Map<string, string>): void {
  out.set(key + " top10", tryOp(() => hits(s.search(q, 10))));
  out.set(key + " top1000", tryOp(() => hits(s.search(q, 1000))));
  out.set(key + " count", tryOp(() => "" + s.count(q)));
  out.set(key + " toString", q.toString());
  out.set(
    key + " after",
    tryOp(() => {
      const td = s.search(q, 3);
      if (td.scoreDocs.length === 0) return "none";
      return hits(s.searchAfter(td.scoreDocs[0]!, q, 3));
    }),
  );
  out.set(
    key + " explain",
    tryOp(() => {
      const td = s.search(q, 2);
      let sb = "";
      for (const sd of td.scoreDocs) {
        const e = s.explain(q, sd.doc);
        sb += sd.doc + ":" + e.isMatch() + ":" + bits(e.getValue()) + "\n" + e.toString().replace(/@[0-9a-f]+/g, "@H");
      }
      return sb;
    }),
  );
  out.set(
    key + " explainMiss",
    tryOp(() => {
      const e = s.explain(q, s.getIndexReader().maxDoc() - 1);
      return e.isMatch() + ":" + bits(e.getValue()) + "\n" + e;
    }),
  );
  out.set(
    key + " collector",
    tryOp(() => {
      const c = TopScoreDocCollector.create(5);
      s.search(q, c);
      const t = new TotalHitCountCollector();
      s.search(q, t);
      return hits(c.topDocs()) + " count=" + t.getTotalHits() + " page2=" + hits(c.topDocs(2, 2));
    }),
  );
}

function pickTerms(r: IndexReader, field: string): Term[] {
  const all: Term[] = [];
  const terms = MultiFields.getTerms(r, field);
  if (terms === null) return all;
  const te = terms.iterator();
  let b: BytesRef | null;
  while ((b = te.next()) !== null && all.length < 20000) all.push(new Term(field, BytesRef.deepCopyOf(b)));
  const picked: Term[] = [];
  const n = all.length;
  if (n === 0) return picked;
  for (const i of [0, Math.trunc(n / 2), n - 1]) {
    if (!picked.some((t) => t.equals(all[i]!))) picked.push(all[i]!);
  }
  return picked;
}

export function searchDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0, 0.3)];
    const simNames = ["default", "bm25", "bm25b"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      out.set("stats", "maxDoc=" + r.maxDoc());
      runQuery(s, "matchall", new MatchAllDocsQuery(), out);
      const boosted = new MatchAllDocsQuery();
      boosted.setBoost(3.5);
      runQuery(s, "matchall^3.5", boosted, out);
      const fields: string[] = [];
      for (const f of MultiFields.getFields(r)) fields.push(f);
      for (const f of fields) {
        out.set(
          f + " collectionStats",
          tryOp(() => {
            const cs = s.collectionStatistics(f);
            return cs.maxDoc() + "," + cs.docCount() + "," + cs.sumTotalTermFreq() + "," + cs.sumDocFreq();
          }),
        );
        for (const t of pickTerms(r, f)) {
          runQuery(s, "term " + f + ":" + t.text(), new TermQuery(t), out);
        }
        const pt = pickTerms(r, f);
        if (pt.length > 0) {
          const bq = new TermQuery(pt[0]!);
          bq.setBoost(2.5);
          runQuery(s, "term^2.5 " + f + ":" + pt[0]!.text(), bq, out);
        }
        runQuery(s, "missing " + f + ":zzzzzzzz", new TermQuery(new Term(f, "zzzzzzzz")), out);
      }
      runQuery(s, "nofield", new TermQuery(new Term("nofield", "x")), out);
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

function bq(min: number, noCoord: boolean, boost: number, ...cl: Array<Occur | Query>): BooleanQuery {
  const q = new BooleanQuery(noCoord);
  for (let i = 0; i < cl.length; i += 2) q.add(cl[i + 1] as Query, cl[i] as Occur);
  if (min > 0) q.setMinimumNumberShouldMatch(min);
  if (boost !== 1) q.setBoost(boost);
  return q;
}

/** direct Scorer iteration (nextDoc then advance) with and without scores */
function scan(s: IndexSearcher, key: string, q: Query, out: Map<string, string>): void {
  for (const needsScores of [true, false]) {
    out.set(
      key + " scan" + needsScores,
      tryOp(() => {
        const w = s.createNormalizedWeight(q, needsScores);
        let sb = "";
        for (const ctx of s.getIndexReader().leaves()) {
          const sc = w.scorer(ctx, ctx.reader().getLiveDocs());
          sb += "[" + ctx.docBase + (sc === null ? ":null" : ":");
          if (sc !== null) {
            let n = 0;
            let d: number;
            while ((d = sc.nextDoc()) !== DocIdSetIterator.NO_MORE_DOCS && n++ < 40) {
              sb += d + "f" + sc.freq() + "/" + (needsScores ? bits(sc.score()) : "") + " ";
            }
            const sc2 = w.scorer(ctx, ctx.reader().getLiveDocs())!;
            sb += " adv:";
            let t = 0;
            n = 0;
            while (n++ < 40) {
              d = sc2.advance(t);
              if (d === DocIdSetIterator.NO_MORE_DOCS) break;
              sb += d + "/" + (needsScores ? bits(sc2.score()) : "") + " ";
              t = d + 3;
            }
          }
          sb += "]";
        }
        return sb;
      }),
    );
  }
}

export function boolDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const ts: Term[] = [];
    let firstField: string | null = null;
    for (const f of MultiFields.getFields(r)) {
      if (firstField === null) firstField = f;
      for (const t of pickTerms(r, f)) if (ts.length < 6) ts.push(t);
    }
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0, 0.3)];
    const simNames = ["default", "bm25", "bm25b"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      if (ts.length > 0) {
        const n = ts.length;
        const A = new TermQuery(ts[0]!), B = new TermQuery(ts[1 % n]!), C = new TermQuery(ts[2 % n]!), D = new TermQuery(ts[3 % n]!);
        const M = new TermQuery(new Term(firstField!, "zzzzzzzz"));
        const A3 = new TermQuery(ts[0]!);
        A3.setBoost(3);
        const MU = Occur.MUST, SH = Occur.SHOULD, MN = Occur.MUST_NOT, FI = Occur.FILTER;
        const qs = new Map<string, Query>();
        qs.set("q01", bq(0, false, 1, SH, A, SH, B));
        qs.set("q02", bq(0, false, 1, SH, A, SH, B, SH, C));
        qs.set("q03", bq(0, false, 1, MU, A, MU, B));
        qs.set("q04", bq(0, false, 1, MU, A, SH, B));
        qs.set("q05", bq(0, false, 1, MU, A, MN, B));
        qs.set("q06", bq(0, false, 1, SH, A, SH, B, MN, C));
        qs.set("q07", bq(0, false, 1, FI, A, SH, B));
        qs.set("q08", bq(0, false, 1, FI, A, MU, B));
        qs.set("q09", bq(0, false, 1, MU, A, SH, B, SH, C));
        qs.set("q10", bq(2, false, 1, SH, A, SH, B, SH, C));
        qs.set("q11", bq(2, false, 1, SH, A, SH, B, SH, C, SH, D, SH, M));
        qs.set("q12", bq(3, false, 1, SH, A, SH, B, SH, C, SH, D));
        qs.set("q13", bq(0, true, 1, SH, A, SH, B));
        qs.set("q14", bq(1, false, 1, MU, A, SH, B, SH, C));
        qs.set("q15", bq(1, false, 1, MU, A, SH, B));
        qs.set("q16", bq(0, false, 1, SH, bq(0, false, 1, SH, A, SH, B), MU, bq(0, false, 2.5, SH, C, SH, M)));
        qs.set("q17", bq(0, false, 1.7, SH, A, SH, B));
        qs.set("q18", bq(0, false, 1, MN, A));
        qs.set("q19", bq(0, false, 1));
        qs.set("q20", bq(0, false, 1, FI, A));
        qs.set("q21", bq(0, false, 1, SH, A, SH, A));
        qs.set("q22", bq(0, false, 1, MU, A, MN, B, MN, C));
        qs.set("q23", bq(0, false, 1, MU, A, SH, M));
        qs.set("q24", bq(0, false, 1, MU, M, SH, A));
        qs.set("q25", bq(0, false, 1, MU, new MatchAllDocsQuery(), MN, A));
        qs.set("q26", bq(0, true, 1, MU, A, MU, B, SH, C, SH, D));
        qs.set("q27", bq(0, false, 1, SH, A, SH, B, SH, C, SH, D, MN, M));
        qs.set("q28", bq(3, false, 1, SH, A, SH, B, SH, C));
        qs.set("q29", bq(2, false, 1, MU, A, FI, B, SH, C, SH, D));
        qs.set("q30", bq(0, false, 2, SH, A));
        qs.set("q31", bq(0, false, 1, SH, A3, SH, B));
        qs.set("q32", bq(0, false, 1, MU, A, MU, B, MU, C, MN, D));
        qs.set("q33", bq(2, true, 1, SH, A, SH, B, SH, C, SH, D));
        qs.set("q34", bq(0, false, 1, MU, bq(0, false, 1, SH, A, SH, B, SH, C), MU, bq(0, false, 1, SH, C, SH, D)));
        for (const [k, q] of qs) {
          runQuery(s, k, q, out);
          scan(s, k, q, out);
        }
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

function pq(slop: number, boost: number, ...tp: Array<Term | number>): PhraseQuery {
  const q = new PhraseQuery();
  for (let i = 0; i < tp.length; i += 2) q.add(tp[i] as Term, tp[i + 1] as number);
  if (slop > 0) q.setSlop(slop);
  if (boost !== 1) q.setBoost(boost);
  return q;
}

/** runs of consecutive positions found in the first documents of a field (deterministic: terms in order) */
function runs(r: IndexReader, field: string): Term[][] {
  const byDoc = new Map<number, Map<number, Term>>();
  const terms = MultiFields.getTerms(r, field);
  const res: Term[][] = [];
  if (terms === null || !terms.hasPositions()) return res;
  const te = terms.iterator();
  let b: BytesRef | null;
  let n = 0;
  while ((b = te.next()) !== null && n++ < 20000) {
    const pe = MultiFields.getTermPositionsEnum(r, null, field, b, PostingsEnum.POSITIONS);
    if (pe === null) continue;
    const t = new Term(field, BytesRef.deepCopyOf(b));
    let d: number;
    while ((d = pe.nextDoc()) !== DocIdSetIterator.NO_MORE_DOCS && d < 40) {
      const f = pe.freq();
      for (let i = 0; i < f; i++) {
        const pos = pe.nextPosition();
        let m = byDoc.get(d);
        if (m === undefined) byDoc.set(d, (m = new Map()));
        if (!m.has(pos)) m.set(pos, t);
      }
    }
  }
  for (const d of [...byDoc.keys()].sort((x, y) => x - y)) {
    const m = byDoc.get(d)!;
    let run: Term[] = [];
    let prev = -2;
    for (const pos of [...m.keys()].sort((x, y) => x - y)) {
      if (pos !== prev + 1) {
        if (run.length >= 3) break;
        run = [];
      }
      run.push(m.get(pos)!);
      prev = pos;
    }
    if (run.length >= 3) {
      res.push(run);
      if (res.length >= 2) break;
    }
  }
  return res;
}

export function phraseDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const qs = new Map<string, Query>();
    let nf = 0;
    for (const f of MultiFields.getFields(r)) {
      const ft = MultiFields.getTerms(r, f);
      const pt = pickTerms(r, f);
      if (ft !== null && !ft.hasPositions() && pt.length >= 2) {
        qs.set("nopos " + f, pq(0, 1, pt[0]!, 0, pt[1]!, 1));
      }
      if (nf >= 2) continue;
      const rs = runs(r, f);
      if (rs.length === 0) continue;
      nf++;
      qs.set("missing " + f, pq(0, 1, new Term(f, "zzzzzzzz"), 0, new Term(f, "zzzzzzzy"), 1));
      qs.set("single " + f, pq(0, 1, pt[0]!, 0));
      for (let ri = 0; ri < rs.length; ri++) {
        const ru = rs[ri]!;
        const k = f + "#" + ri + " ";
        const a = ru[0]!, bb = ru[1]!, c = ru[2]!;
        const d = ru.length > 3 ? ru[3]! : ru[0]!;
        qs.set(k + "p2", pq(0, 1, a, 0, bb, 1));
        qs.set(k + "p3", pq(0, 1, a, 0, bb, 1, c, 2));
        qs.set(k + "p4", pq(0, 1, a, 0, bb, 1, c, 2, d, 3));
        qs.set(k + "p2^2.5", pq(0, 2.5, a, 0, bb, 1));
        qs.set(k + "p2rev", pq(0, 1, bb, 0, a, 1));
        qs.set(k + "p2rev~2", pq(2, 1, bb, 0, a, 1));
        qs.set(k + "p2rev~5", pq(5, 1, bb, 0, a, 1));
        qs.set(k + "p2~1", pq(1, 1, a, 0, bb, 1));
        qs.set(k + "p3~1", pq(1, 1, a, 0, bb, 1, c, 2));
        qs.set(k + "p3shuf~4", pq(4, 1, c, 0, a, 1, bb, 2));
        qs.set(k + "p4~3", pq(3, 1, a, 0, bb, 1, c, 2, d, 3));
        qs.set(k + "p4rev~10", pq(10, 1, d, 0, c, 1, bb, 2, a, 3));
        qs.set(k + "gap", pq(0, 1, a, 0, c, 2));
        qs.set(k + "gap~1", pq(1, 1, a, 0, c, 3));
        qs.set(k + "start3", pq(0, 1, a, 3, bb, 4));
        qs.set(k + "rpt", pq(0, 1, a, 0, bb, 1, a, 2));
        qs.set(k + "rpt~3", pq(3, 1, a, 0, bb, 1, a, 2));
        qs.set(k + "rpt2~2", pq(2, 1, a, 0, a, 1));
        qs.set(k + "rpt2", pq(0, 1, a, 0, a, 1));
        qs.set(k + "rpt3~6", pq(6, 1, a, 0, bb, 1, a, 2, bb, 3));
        qs.set(k + "samepos", pq(0, 1, a, 0, bb, 0));
        qs.set(k + "samepos~1", pq(1, 1, a, 0, bb, 0));
        qs.set(k + "bool", bq(0, false, 1, Occur.MUST, pq(0, 1, a, 0, bb, 1), Occur.SHOULD, pq(1, 1, bb, 0, c, 1)));
      }
    }
    qs.set("empty", new PhraseQuery());
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0, 0.3)];
    const simNames = ["default", "bm25", "bm25b"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      for (const [k, q] of qs) {
        runQuery(s, k, q, out);
        scan(s, k, q, out);
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

const strictUtf8 = new TextDecoder("utf-8", { fatal: true });

/** the term text when the bytes are strict UTF-8, else null */
function cleanText(b: BytesRef): string | null {
  try {
    return strictUtf8.decode(b.bytes.subarray(b.offset, b.offset + b.length));
  } catch {
    return null;
  }
}

const cps = (s: string): string[] => Array.from(s);
const cpPrefix = (s: string, n: number): string => cps(s).slice(0, n).join("");
const cpSuffix = (s: string, n: number): string => {
  const a = cps(s);
  return a.slice(a.length - Math.min(n, a.length)).join("");
};
const cpLen = (s: string): number => cps(s).length;
const rep = (x: string, n: number): string => x.repeat(Math.max(0, n));

/** first two code points swapped (a typo) */
function swap2(s: string): string {
  const a = cps(s);
  if (a.length >= 2) {
    const t = a[0]!;
    a[0] = a[1]!;
    a[1] = t;
  }
  return a.join("");
}

function mtq<Q extends MultiTermQuery>(q: Q, rm: RewriteMethod | null, boost: number): Q {
  if (rm !== null) q.setRewriteMethod(rm);
  if (boost !== 1) q.setBoost(boost);
  return q;
}

export function multiDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const fields: string[] = [];
    for (const f of MultiFields.getFields(r)) if (fields.length < 2) fields.push(f);
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity()];
    const simNames = ["default", "bm25"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      for (let fi = 0; fi < fields.length; fi++) {
        const f = fields[fi]!;
        const P = "f" + fi + ":";
        const bs: BytesRef[] = [];
        const ss: string[] = [];
        const terms = MultiFields.getTerms(r, f);
        if (terms !== null) {
          const te = terms.iterator();
          let b: BytesRef | null;
          let seen = 0;
          while ((b = te.next()) !== null && seen++ < 5000) {
            const txt = cleanText(b);
            if (txt !== null) {
              bs.push(BytesRef.deepCopyOf(b));
              ss.push(txt);
            }
          }
        }
        const n = ss.length;
        if (n < 3) continue;
        const ix = [0, Math.trunc(n / 4), Math.trunc(n / 2), Math.trunc((3 * n) / 4), n - 1];
        const [b0, b1, bm, b3, bl] = ix.map((i) => bs[i]!) as [BytesRef, BytesRef, BytesRef, BytesRef, BytesRef];
        const [s0, s1, sm, s3, sl] = ix.map((i) => ss[i]!) as [string, string, string, string, string];
        const SB = MultiTermQuery.SCORING_BOOLEAN_REWRITE;
        const CB = MultiTermQuery.CONSTANT_SCORE_BOOLEAN_REWRITE;
        const TT = new MultiTermQuery.TopTermsScoringBooleanQueryRewrite(4);
        const TO = new MultiTermQuery.TopTermsBoostOnlyBooleanQueryRewrite(3);
        const BL = new MultiTermQuery.TopTermsBlendedFreqScoringRewrite(5);
        const qs = new Map<string, Query>();
        const putQ = (key: string, sup: () => Query): void => {
          try {
            qs.set(key, sup());
          } catch (t) {
            out.set(key + " ctor", "EX:" + ex(t));
          }
        };
        const T = (text: string): Term => new Term(f, text);
        putQ(P + "r01", () => mtq(new TermRangeQuery(f, b0, bm, true, true), null, 1));
        putQ(P + "r02", () => mtq(new TermRangeQuery(f, b1, b3, false, false), null, 1));
        putQ(P + "r03", () => mtq(new TermRangeQuery(f, bm, null, true, true), null, 1));
        putQ(P + "r04", () => mtq(new TermRangeQuery(f, null, b1, true, true), null, 1));
        putQ(P + "r05", () => mtq(new TermRangeQuery(f, b0, bl, true, false), SB, 1));
        putQ(P + "r06", () => mtq(new TermRangeQuery(f, b1, b3, true, true), CB, 1));
        putQ(P + "r07", () => mtq(new TermRangeQuery(f, bm, bm, true, true), null, 1));
        putQ(P + "r08", () => mtq(new TermRangeQuery(f, b0, b3, true, true), null, 2.5));
        putQ(P + "r09", () => mtq(new TermRangeQuery(f, b0, bl, true, true), TT, 1));
        putQ(P + "r10", () => mtq(new TermRangeQuery(f, b0, bl, true, true), TO, 1));
        putQ(P + "r11", () => mtq(new TermRangeQuery(f, b3, b1, true, true), null, 1));
        putQ(P + "r12", () => mtq(new TermRangeQuery(f, null, null, true, true), null, 1));
        putQ(P + "p01", () => mtq(new PrefixQuery(T(cpPrefix(sm, 1))), null, 1));
        putQ(P + "p02", () => mtq(new PrefixQuery(T(cpPrefix(s1, 2))), null, 1));
        putQ(P + "p03", () => mtq(new PrefixQuery(T(cpPrefix(s3, 3))), SB, 1));
        putQ(P + "p04", () => mtq(new PrefixQuery(T(s0)), null, 1));
        putQ(P + "p05", () => mtq(new PrefixQuery(T("zzzzzzzz")), null, 1));
        putQ(P + "p06", () => mtq(new PrefixQuery(T("")), null, 1));
        putQ(P + "p07", () => mtq(new PrefixQuery(T(cpPrefix(sl, 2))), CB, 1));
        putQ(P + "p08", () => mtq(new PrefixQuery(T(cpPrefix(sm, 1))), BL, 1));
        putQ(P + "p09", () => mtq(new PrefixQuery(T(cpPrefix(s1, 1))), null, 3));
        putQ(P + "w01", () => mtq(new WildcardQuery(T(cpPrefix(s1, 2) + "*")), null, 1));
        putQ(P + "w02", () => mtq(new WildcardQuery(T("*" + cpSuffix(sm, 2))), null, 1));
        putQ(P + "w03", () => mtq(new WildcardQuery(T(cpPrefix(s3, 1) + rep("?", cpLen(s3) - 1))), null, 1));
        putQ(P + "w04", () => mtq(new WildcardQuery(T("*" + cpSuffix(cpPrefix(sl, 3), 2) + "*")), null, 1));
        putQ(P + "w05", () => mtq(new WildcardQuery(T("?" + cpSuffix(s0, Math.max(0, cpLen(s0) - 1)))), null, 1));
        putQ(P + "w06", () => mtq(new WildcardQuery(T("*")), null, 1));
        putQ(P + "w07", () => mtq(new WildcardQuery(T("\\*")), null, 1));
        putQ(P + "w08", () => mtq(new WildcardQuery(T(cpPrefix(sm, 1) + "*" + cpSuffix(sm, 1))), SB, 1));
        putQ(P + "w09", () => mtq(new WildcardQuery(T(cpPrefix(s1, 1) + "*")), CB, 1));
        putQ(P + "w10", () => mtq(new WildcardQuery(T(sm)), null, 1));
        putQ(P + "x01", () => mtq(new RegexpQuery(T(cpPrefix(sm, 1) + ".*")), null, 1));
        putQ(P + "x02", () => mtq(new RegexpQuery(T("(" + cpPrefix(s0, 1) + "|" + cpPrefix(sl, 1) + ").*")), null, 1));
        putQ(P + "x03", () => mtq(new RegexpQuery(T("[a-m].*")), null, 1));
        putQ(P + "x04", () => mtq(new RegexpQuery(T(".*" + cpSuffix(s1, 1) + "?")), null, 1));
        putQ(P + "x05", () => mtq(new RegexpQuery(T(cpPrefix(s3, 1) + "[a-z]{2,4}")), null, 1));
        putQ(P + "x06", () => mtq(new RegexpQuery(T("~(" + cpPrefix(sm, 2) + ".*)")), null, 1));
        putQ(P + "x07", () => mtq(new RegexpQuery(T(cpPrefix(s1, 1) + "[a-z]+")), SB, 1));
        putQ(P + "x08", () => mtq(new RegexpQuery(T("(")), null, 1));
        putQ(P + "x09", () => mtq(new RegexpQuery(T("[a-z0-9]+(a|e)")), CB, 1));
        putQ(P + "x10", () => mtq(new RegexpQuery(T("<1-30>")), null, 1));
        putQ(P + "x11", () => mtq(new RegexpQuery(T(".*[0-9].*&.*[a-z].*")), null, 1));
        putQ(P + "x12", () => mtq(new RegexpQuery(T("")), null, 1));
        putQ(P + "z01", () => mtq(new FuzzyQuery(T(sm), 1), null, 1));
        putQ(P + "z02", () => mtq(new FuzzyQuery(T(sm), 2), null, 1));
        putQ(P + "z03", () => mtq(new FuzzyQuery(T(s1), 2, 1), null, 1));
        putQ(P + "z04", () => mtq(new FuzzyQuery(T(s3), 1, 2, 50, false), null, 1));
        putQ(P + "z05", () => mtq(new FuzzyQuery(T(sm), 0), null, 1));
        putQ(P + "z06", () => mtq(new FuzzyQuery(T(swap2(sm)), 1), null, 1));
        putQ(P + "z07", () => mtq(new FuzzyQuery(T(swap2(sm)), 1, 0, 50, false), null, 1));
        putQ(P + "z08", () => mtq(new FuzzyQuery(T(cpPrefix(sm, Math.max(1, cpLen(sm) - 1))), 2), null, 1));
        putQ(P + "z09", () => mtq(new FuzzyQuery(T(sm), 1), SB, 1));
        putQ(P + "z10", () => mtq(new FuzzyQuery(T(sm), 2, 0, 3, true), null, 1));
        putQ(P + "z11", () => mtq(new FuzzyQuery(T(sm), 2), CB, 1));
        putQ(P + "z12", () => mtq(new FuzzyQuery(T(sl), 2, 0, 1, true), null, 1));
        putQ(P + "z13", () => mtq(new FuzzyQuery(T("zzzzzzzzz"), 2), null, 1));
        putQ(P + "z14", () => mtq(new FuzzyQuery(T(sm), 2, 1000), null, 1));
        putQ(P + "z15", () => mtq(new FuzzyQuery(T(s1), 1), TO, 1));
        for (const [k, q] of qs) {
          runQuery(s, k, q, out);
          if (si === 0) scan(s, k, q, out);
        }
        if (si === 0) {
          const res = [cpPrefix(sm, 1) + ".*", "(" + cpPrefix(s0, 1) + "|" + cpPrefix(sl, 1) + ").*", "[a-m].*", ".*" + cpSuffix(s1, 1) + "?", cpPrefix(s3, 1) + "[a-z]{2,4}", "~(" + cpPrefix(sm, 2) + ".*)", "[a-z0-9]+(a|e)", "<1-30>", ".*[0-9].*&.*[a-z].*", "(ab|cd)*e+", "a{3,}", "[^a-c]x?"];
          for (let i = 0; i < res.length; i++) {
            const re = res[i]!;
            out.set(P + "auto-re" + i, tryOp(() => new LuceneRegExp(re).toAutomaton().toDot()));
          }
          for (const w of [sm, s1, s3]) {
            for (let d = 0; d <= 2; d++) {
              for (const tr of [true, false]) {
                out.set(
                  P + "auto-lev" + cpLen(w) + "-" + d + (tr ? "t" : "n") + "-" + (javaStringHashCode(w) >>> 0).toString(16),
                  tryOp(() => {
                    const a = new LevenshteinAutomata(w, tr).toAutomaton(d, d === 1 ? "p" : "");
                    return a === null ? "null" : a.toDot();
                  }),
                );
              }
            }
          }
        }
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

type NumVal = number | bigint;

function num(f: string, isLong: boolean, k: number, st: number, mn: NumVal | null, mx: NumVal | null, i1: boolean, i2: boolean, rm: RewriteMethod | null, boost: number): Query {
  let q: NumericRangeQuery;
  const a = st < 0 ? [f] : [f, st];
  if (isLong && k === 0) q = (NumericRangeQuery.newLongRange as (...x: unknown[]) => NumericRangeQuery)(...a, mn, mx, i1, i2);
  else if (isLong) q = (NumericRangeQuery.newDoubleRange as (...x: unknown[]) => NumericRangeQuery)(...a, mn, mx, i1, i2);
  else if (k === 0) q = (NumericRangeQuery.newIntRange as (...x: unknown[]) => NumericRangeQuery)(...a, mn, mx, i1, i2);
  else q = (NumericRangeQuery.newFloatRange as (...x: unknown[]) => NumericRangeQuery)(...a, mn, mx, i1, i2);
  return mtq(q, rm, boost);
}

export function numericDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity()];
    const simNames = ["default", "bm25"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      let fi = 0;
      for (const f of MultiFields.getFields(r)) {
        const terms = MultiFields.getTerms(r, f);
        if (terms === null) continue;
        const te = terms.iterator();
        let b = te.next();
        if (b === null || b.length === 0) continue;
        const c0 = b.bytes[b.offset]! & 0xff;
        const isLong = c0 === 0x20 && b.length === 11;
        const isInt = c0 === 0x60 && b.length === 6;
        if (!isLong && !isInt) continue;
        const vals: bigint[] = [];
        do {
          if ((b.bytes[b.offset]! & 0xff) !== c0) break;
          vals.push(isLong ? NumericUtils.prefixCodedToLong(b) : BigInt(NumericUtils.prefixCodedToInt(b)));
        } while ((b = te.next()) !== null && vals.length < 20000);
        const n = vals.length;
        if (n < 5) continue;
        const v = [vals[0]!, vals[Math.trunc(n / 4)]!, vals[Math.trunc(n / 2)]!, vals[Math.trunc((3 * n) / 4)]!, vals[n - 1]!];
        const qs = new Map<string, Query>();
        const P = "f" + fi++ + ":";
        const SB = MultiTermQuery.SCORING_BOOLEAN_REWRITE;
        const CB = MultiTermQuery.CONSTANT_SCORE_BOOLEAN_REWRITE;
        const TT = new MultiTermQuery.TopTermsScoringBooleanQueryRewrite(3);
        const putQ = (key: string, sup: () => Query): void => {
          try {
            qs.set(key, sup());
          } catch (t) {
            out.set(key + " ctor", "EX:" + ex(t));
          }
        };
        for (let k = 0; k < 2; k++) {
          const K = P + (isLong ? (k === 0 ? "L" : "D") : k === 0 ? "I" : "F");
          const o: NumVal[] = [];
          let ok = true;
          for (let i = 0; i < 5; i++) {
            if (isLong) {
              if (k === 0) o.push(v[i]!);
              else {
                const d = NumericUtils.sortableLongToDouble(v[i]!);
                if (Number.isNaN(d) || !Number.isFinite(d)) ok = false;
                o.push(d);
              }
            } else if (k === 0) o.push(Number(v[i]!) | 0);
            else {
              const d = NumericUtils.sortableIntToFloat(Number(v[i]!) | 0);
              if (Number.isNaN(d) || !Number.isFinite(d)) ok = false;
              o.push(d);
            }
          }
          if (!ok) continue;
          const steps = isLong ? [16, 4, 8] : [8, 4, 2];
          for (const st of steps) {
            const S = K + st + ":";
            putQ(S + "n01", () => num(f, isLong, k, st, o[1]!, o[3]!, true, true, null, 1));
            putQ(S + "n02", () => num(f, isLong, k, st, o[1]!, o[3]!, false, false, null, 1));
            putQ(S + "n03", () => num(f, isLong, k, st, o[0]!, null, true, true, null, 1));
            putQ(S + "n04", () => num(f, isLong, k, st, null, o[3]!, true, true, null, 1));
            putQ(S + "n05", () => num(f, isLong, k, st, o[2]!, o[2]!, true, true, null, 1));
            putQ(S + "n06", () => num(f, isLong, k, st, o[2]!, o[2]!, false, false, null, 1));
            putQ(S + "n07", () => num(f, isLong, k, st, o[3]!, o[1]!, true, true, null, 1));
            putQ(S + "n08", () => num(f, isLong, k, st, null, null, true, true, null, 1));
            putQ(S + "n09", () => num(f, isLong, k, st, o[0]!, o[4]!, true, true, null, 2));
            putQ(S + "n10", () => num(f, isLong, k, st, o[1]!, o[3]!, true, true, SB, 1));
            putQ(S + "n11", () => num(f, isLong, k, st, o[1]!, o[4]!, false, true, CB, 1));
            putQ(S + "n12", () => num(f, isLong, k, st, o[0]!, o[4]!, true, true, TT, 1));
          }
          putQ(K + "dflt", () => num(f, isLong, k, -1, o[1]!, o[3]!, true, false, null, 1));
        }
        for (const [key, q] of qs) {
          runQuery(s, key, q, out);
          if (si === 0 && key.includes("n01")) scan(s, key, q, out);
        }
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}
