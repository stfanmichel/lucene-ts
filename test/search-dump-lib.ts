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
