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
import { TermQuery } from "../src/search/TermQuery.js";
import { TopDocs } from "../src/search/TopDocs.js";
import { TopScoreDocCollector } from "../src/search/TopScoreDocCollector.js";
import { TotalHitCountCollector } from "../src/search/TotalHitCountCollector.js";
import type { Directory } from "../src/store/Directory.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { Float } from "../src/util/JavaNumbers.js";
import { stripResource } from "./dv-dump-lib.js";
import { crc32 } from "node:zlib";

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
