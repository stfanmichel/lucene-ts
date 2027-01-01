/** TypeScript counterpart of tools/golden/.../GoldenSearch.java: the same queries run through the TS IndexSearcher. */
import { QueryParser } from "../src/queryparser/classic/QueryParser.js";
import { KeywordAnalyzer } from "../src/analysis/core/KeywordAnalyzer.js";
import { StandardAnalyzer } from "../src/analysis/standard/StandardAnalyzer.js";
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
import { MultiPhraseQuery } from "../src/search/MultiPhraseQuery.js";
import { DisjunctionMaxQuery } from "../src/search/DisjunctionMaxQuery.js";
import { MatchNoDocsQuery } from "../src/search/MatchNoDocsQuery.js";
import { SpanQuery } from "../src/search/spans/SpanQuery.js";
import { SpanTermQuery } from "../src/search/spans/SpanTermQuery.js";
import { SpanNearQuery } from "../src/search/spans/SpanNearQuery.js";
import { SpanOrQuery } from "../src/search/spans/SpanOrQuery.js";
import { SpanNotQuery } from "../src/search/spans/SpanNotQuery.js";
import { SpanFirstQuery } from "../src/search/spans/SpanFirstQuery.js";
import { SpanPositionRangeQuery } from "../src/search/spans/SpanPositionRangeQuery.js";
import { SpanContainingQuery } from "../src/search/spans/SpanContainingQuery.js";
import { SpanWithinQuery } from "../src/search/spans/SpanWithinQuery.js";
import { FieldMaskingSpanQuery } from "../src/search/spans/FieldMaskingSpanQuery.js";
import { SpanMultiTermQueryWrapper } from "../src/search/spans/SpanMultiTermQueryWrapper.js";
import { SpanPayloadCheckQuery } from "../src/search/spans/SpanPayloadCheckQuery.js";
import { SpanNearPayloadCheckQuery } from "../src/search/spans/SpanNearPayloadCheckQuery.js";
import { PostingsEnum } from "../src/index/PostingsEnum.js";
import { TermQuery } from "../src/search/TermQuery.js";
import { TopDocs } from "../src/search/TopDocs.js";
import { TopScoreDocCollector } from "../src/search/TopScoreDocCollector.js";
import { TotalHitCountCollector } from "../src/search/TotalHitCountCollector.js";
import type { Directory } from "../src/store/Directory.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { Float } from "../src/util/JavaNumbers.js";
import { DocValuesType } from "../src/index/DocValuesType.js";
import { FieldDoc } from "../src/search/FieldDoc.js";
import { Sort } from "../src/search/Sort.js";
import { SortedNumericSortField } from "../src/search/SortedNumericSortField.js";
import { SortedNumericSelectorType } from "../src/search/SortedNumericSelector.js";
import { SortedSetSortField } from "../src/search/SortedSetSortField.js";
import { SortedSetSelectorType } from "../src/search/SortedSetSelector.js";
import { SortField, SortFieldType } from "../src/search/SortField.js";
import { TopFieldCollector } from "../src/search/TopFieldCollector.js";
import { TopFieldDocs } from "../src/search/TopDocs.js";
import { Double } from "../src/util/JavaNumbers.js";
import { stripResource } from "./dv-dump-lib.js";
import { FieldValueQuery } from "../src/search/FieldValueQuery.js";
import { DocValuesRangeQuery } from "../src/search/DocValuesRangeQuery.js";
import { DocValuesTermsQuery } from "../src/search/DocValuesTermsQuery.js";
import { DocValuesRewriteMethod } from "../src/search/DocValuesRewriteMethod.js";
import { DocValues } from "../src/index/DocValues.js";
import { Filter } from "../src/search/Filter.js";
import { FilteredQuery } from "../src/search/FilteredQuery.js";
import { QueryWrapperFilter } from "../src/search/QueryWrapperFilter.js";
import { TermRangeFilter } from "../src/search/TermRangeFilter.js";
import { PrefixFilter } from "../src/search/PrefixFilter.js";
import { NumericRangeFilter } from "../src/search/NumericRangeFilter.js";
import { FieldValueFilter } from "../src/search/FieldValueFilter.js";
import { DocValuesRangeFilter } from "../src/search/DocValuesRangeFilter.js";
import { DocValuesTermsFilter } from "../src/search/DocValuesTermsFilter.js";
import { DocTermOrdsRangeFilter } from "../src/search/DocTermOrdsRangeFilter.js";
import { MultiCollector } from "../src/search/MultiCollector.js";
import { PositiveScoresOnlyCollector } from "../src/search/PositiveScoresOnlyCollector.js";
import { CachingCollector } from "../src/search/CachingCollector.js";
import { TimeLimitingCollector, TimeExceededException } from "../src/search/TimeLimitingCollector.js";
import { SimpleCollector } from "../src/search/SimpleCollector.js";
import { Counter } from "../src/util/Counter.js";
import { ConstantScoreQuery } from "../src/search/ConstantScoreQuery.js";
import { QueryRescorer } from "../src/search/QueryRescorer.js";
import { SortRescorer } from "../src/search/SortRescorer.js";
import { NGramPhraseQuery } from "../src/search/NGramPhraseQuery.js";
import { DocTermOrdsRewriteMethod } from "../src/search/DocTermOrdsRewriteMethod.js";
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

const T = (...t: Term[]): Term[] => t;

function mp(slop: number, boost: number, ...tp: Array<Term[] | number>): MultiPhraseQuery {
  const q = new MultiPhraseQuery();
  for (let i = 0; i < tp.length; i += 2) q.add(tp[i] as Term[], tp[i + 1] as number);
  if (slop > 0) q.setSlop(slop);
  if (boost !== 1) q.setBoost(boost);
  return q;
}

export function mphraseDump(dir: Directory): Record<string, Record<string, string>> {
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
        qs.set("nopos " + f, mp(0, 1, T(pt[0]!), 0, T(pt[1]!), 1));
      }
      if (nf >= 2) continue;
      const rs = runs(r, f);
      if (rs.length === 0) continue;
      nf++;
      const z = new Term(f, "zzzzzzzz");
      qs.set("missing " + f, mp(0, 1, T(z), 0, T(new Term(f, "zzzzzzzy")), 1));
      qs.set("single " + f, mp(0, 1, T(pt[0]!), 0));
      qs.set("single2 " + f, mp(0, 1, T(pt[0]!, pt[pt.length - 1]!), 0));
      for (let ri = 0; ri < rs.length; ri++) {
        const ru = rs[ri]!;
        const k = f + "#" + ri + " ";
        const a = ru[0]!, bb = ru[1]!, c = ru[2]!;
        const d = ru.length > 3 ? ru[3]! : ru[0]!;
        for (const sl of [0, 1, 2, 5]) {
          const K = k + "~" + sl + " ";
          qs.set(K + "plain2", mp(sl, 1, T(a), 0, T(bb), 1));
          qs.set(K + "plain3", mp(sl, 1, T(a), 0, T(bb), 1, T(c), 2));
          qs.set(K + "u1", mp(sl, 1, T(a, c), 0, T(bb), 1));
          qs.set(K + "u2", mp(sl, 1, T(a), 0, T(bb, c), 1));
          qs.set(K + "u12", mp(sl, 1, T(a, d), 0, T(bb, c), 1));
          qs.set(K + "u123", mp(sl, 1, T(a, d), 0, T(bb, c), 1, T(c, a, bb), 2));
          qs.set(K + "miss1", mp(sl, 1, T(a, z), 0, T(bb), 1));
          qs.set(K + "miss2", mp(sl, 1, T(z), 0, T(bb), 1));
          qs.set(K + "rep", mp(sl, 1, T(a, bb), 0, T(a, bb), 1));
          qs.set(K + "rep3", mp(sl, 1, T(a, bb), 0, T(a, bb), 1, T(a, bb), 2));
          qs.set(K + "gap", mp(sl, 1, T(a), 0, T(c, d), 2));
          qs.set(K + "gap2", mp(sl, 1, T(a, bb), 1, T(c, d), 4));
          qs.set(K + "samepos", mp(sl, 1, T(a), 0, T(bb, c), 0));
          qs.set(K + "rev", mp(sl, 1, T(bb, c), 0, T(a, d), 1));
          qs.set(K + "dup", mp(sl, 1, T(a, a), 0, T(bb, bb), 1));
        }
        qs.set(k + "u12^2.5", mp(0, 2.5, T(a, d), 0, T(bb, c), 1));
        qs.set(k + "u12~3^2.5", mp(3, 2.5, T(a, d), 0, T(bb, c), 1));
        qs.set(k + "bool", bq(0, false, 1, Occur.MUST, mp(0, 1, T(a, c), 0, T(bb, d), 1), Occur.SHOULD, mp(1, 1, T(bb), 0, T(c, a), 1)));
      }
    }
    qs.set("empty", new MultiPhraseQuery());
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

const st = (t: Term): SpanTermQuery => new SpanTermQuery(t);
function sbo<Q extends Query>(q: Q, boost: number): Q {
  q.setBoost(boost);
  return q;
}
const near = (slop: number, ordered: boolean, ...c: SpanQuery[]): SpanNearQuery => new SpanNearQuery(c, slop, ordered);
function mtqp<Q extends MultiTermQuery>(q: Q, rm: RewriteMethod): Q {
  q.setRewriteMethod(rm);
  return q;
}

function upTo(b: BytesRef): BytesRef {
  const x = new Uint8Array(b.length + 1);
  x.set(b.bytes.subarray(b.offset, b.offset + b.length), 0);
  x[b.length] = 0xff;
  return new BytesRef(x);
}

export function spansDump(dir: Directory): Record<string, Record<string, string>> {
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
        qs.set("nopos " + f, new SpanNearQuery([st(pt[0]!), st(pt[1]!)], 0, true));
      }
      if (nf >= 2) continue;
      const rs = runs(r, f);
      if (rs.length === 0) continue;
      nf++;
      const z = new Term(f, "zzzzzzzz");
      qs.set("missing " + f, st(z));
      qs.set("single " + f, st(pt[0]!));
      for (let ri = 0; ri < rs.length; ri++) {
        const ru = rs[ri]!;
        const k = f + "#" + ri + " ";
        const a = ru[0]!, bb = ru[1]!, c = ru[2]!;
        const d = ru.length > 3 ? ru[3]! : ru[0]!;
        qs.set(k + "term", st(a));
        qs.set(k + "term^3", sbo(st(a), 3));
        for (const sl of [0, 1, 3, 10]) {
          for (const ord of [true, false]) {
            const K = k + "near" + sl + (ord ? "o " : "u ");
            qs.set(K + "ab", near(sl, ord, st(a), st(bb)));
            qs.set(K + "ba", near(sl, ord, st(bb), st(a)));
            qs.set(K + "abc", near(sl, ord, st(a), st(bb), st(c)));
            qs.set(K + "cab", near(sl, ord, st(c), st(a), st(bb)));
            qs.set(K + "aa", near(sl, ord, st(a), st(a)));
            qs.set(K + "abcd", near(sl, ord, st(a), st(bb), st(c), st(d)));
            qs.set(K + "az", near(sl, ord, st(a), st(z)));
            qs.set(K + "orab_c", near(sl, ord, new SpanOrQuery(st(a), st(bb)), st(c)));
            qs.set(K + "nest", near(sl, ord, near(sl, ord, st(a), st(bb)), st(c)));
            qs.set(K + "nest2", near(sl, ord, st(a), near(sl, !ord, st(bb), st(c))));
            qs.set(K + "^2", sbo(near(sl, ord, st(a), st(bb)), 2));
          }
        }
        qs.set(k + "or ab", new SpanOrQuery(st(a), st(bb)));
        qs.set(k + "or abcd", new SpanOrQuery(st(a), st(bb), st(c), st(d)));
        qs.set(k + "or az", new SpanOrQuery(st(a), st(z)));
        qs.set(k + "or zz", new SpanOrQuery(st(z), st(z)));
        qs.set(k + "or aa", new SpanOrQuery(st(a), st(a)));
        qs.set(k + "or nest", new SpanOrQuery(near(1, true, st(a), st(bb)), st(c)));
        qs.set(k + "or near2", new SpanOrQuery(near(2, true, st(a), st(bb)), near(2, false, st(bb), st(c))));
        qs.set(k + "or empty", new SpanOrQuery());
        qs.set(k + "not ab_c", new SpanNotQuery(near(3, true, st(a), st(bb)), st(c)));
        qs.set(k + "not a_a", new SpanNotQuery(st(a), st(a)));
        qs.set(k + "not a_z", new SpanNotQuery(st(a), st(z)));
        qs.set(k + "not or_b", new SpanNotQuery(new SpanOrQuery(st(a), st(bb), st(c)), st(bb)));
        qs.set(k + "not near_or d1", new SpanNotQuery(near(5, false, st(a), st(c)), new SpanOrQuery(st(bb), st(d)), 1));
        qs.set(k + "not near_or p2q3", new SpanNotQuery(near(5, false, st(a), st(c)), new SpanOrQuery(st(bb), st(d)), 2, 3));
        qs.set(k + "not orr_near", new SpanNotQuery(new SpanOrQuery(st(a), st(c)), near(2, true, st(a), st(bb)), 0, 1));
        qs.set(k + "not neg", new SpanNotQuery(new SpanOrQuery(st(a), st(c)), st(bb), -4, -2));
        for (const e of [1, 2, 5, 30]) {
          qs.set(k + "first a" + e, new SpanFirstQuery(st(a), e));
          qs.set(k + "first near" + e, new SpanFirstQuery(near(2, true, st(a), st(bb)), e));
          qs.set(k + "first or" + e, new SpanFirstQuery(new SpanOrQuery(st(a), st(bb), st(c)), e));
        }
        qs.set(k + "range or 2-20", new SpanPositionRangeQuery(new SpanOrQuery(st(a), st(bb), st(c)), 2, 20));
        qs.set(k + "range a 0-3", new SpanPositionRangeQuery(st(a), 0, 3));
        qs.set(k + "range near 5-9", new SpanPositionRangeQuery(near(3, false, st(a), st(bb)), 5, 9));
        qs.set(k + "containing", new SpanContainingQuery(near(5, false, st(a), st(c)), st(bb)));
        qs.set(k + "containing or", new SpanContainingQuery(near(8, true, st(a), st(c)), new SpanOrQuery(st(bb), st(d))));
        qs.set(k + "containing same", new SpanContainingQuery(near(3, false, st(a), st(bb)), st(a)));
        qs.set(k + "within", new SpanWithinQuery(near(5, false, st(a), st(c)), st(bb)));
        qs.set(k + "within or", new SpanWithinQuery(near(8, true, st(a), st(c)), new SpanOrQuery(st(bb), st(d))));
        qs.set(k + "within same", new SpanWithinQuery(near(3, false, st(a), st(bb)), st(a)));
        qs.set(k + "containing^2", sbo(new SpanContainingQuery(near(5, false, st(a), st(c)), st(bb)), 2));
        qs.set(k + "mask a", new FieldMaskingSpanQuery(st(a), "other"));
        qs.set(k + "mask a as f", new FieldMaskingSpanQuery(st(a), f));
        qs.set(k + "near mask", near(2, false, st(a), new FieldMaskingSpanQuery(st(bb), f)));
        const ptext = cleanText(a.bytes());
        if (ptext !== null && ptext.length > 0) {
          const pn = Math.max(1, cpLen(ptext) - 1);
          const pre = cpPrefix(ptext, pn);
          const wc = cpPrefix(ptext, pn) + "*";
          qs.set(k + "mtq prefix", new SpanMultiTermQueryWrapper(new PrefixQuery(new Term(f, pre))));
          qs.set(k + "mtq wildcard", new SpanMultiTermQueryWrapper(new WildcardQuery(new Term(f, wc))));
          qs.set(k + "mtq prefix top3", new SpanMultiTermQueryWrapper(mtqp(new PrefixQuery(new Term(f, pre)), new MultiTermQuery.TopTermsScoringBooleanQueryRewrite(3))));
          qs.set(k + "mtq range", new SpanMultiTermQueryWrapper(new TermRangeQuery(f, a.bytes(), upTo(a.bytes()), true, true)));
          qs.set(k + "mtq near", near(3, false, new SpanMultiTermQueryWrapper(new PrefixQuery(new Term(f, pre))), st(bb)));
          qs.set(k + "mtq fuzzy", new SpanMultiTermQueryWrapper(new FuzzyQuery(a, 1, 0, 50, true)));
          qs.set(k + "mtq^2", sbo(new SpanMultiTermQueryWrapper(new PrefixQuery(new Term(f, pre))), 2));
        }
        qs.set(k + "paycheck a", new SpanPayloadCheckQuery(st(a), [Uint8Array.of(1)]));
        qs.set(k + "paycheck empty", new SpanPayloadCheckQuery(st(a), []));
        qs.set(k + "paycheck or", new SpanPayloadCheckQuery(new SpanOrQuery(st(a), st(bb)), [Uint8Array.of(1, 2)]));
        try {
          qs.set(k + "paycheck near ctor", new SpanPayloadCheckQuery(near(1, true, st(a), st(bb)), []));
        } catch {
          qs.set(k + "paycheck near ctor threw", new SpanOrQuery());
        }
        qs.set(k + "nearpay", new SpanNearPayloadCheckQuery(near(2, true, st(a), st(bb)), [Uint8Array.of(1)]));
        qs.set(k + "nearpay empty", new SpanNearPayloadCheckQuery(near(2, true, st(a), st(bb)), []));
        qs.set(k + "bool", bq(0, false, 1, Occur.MUST, near(3, false, st(a), st(bb)), Occur.SHOULD, new SpanFirstQuery(st(c), 10), Occur.MUST_NOT, new TermQuery(d)));
        const ph = new PhraseQuery();
        ph.add(a);
        ph.add(bb);
        qs.set(k + "bool2", bq(0, false, 1, Occur.SHOULD, new SpanOrQuery(st(a), st(bb)), Occur.SHOULD, ph));
      }
    }
    qs.set("empty", new SpanOrQuery());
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

function dm(tb: number, ...qs: Query[]): DisjunctionMaxQuery {
  const q = new DisjunctionMaxQuery(tb);
  for (const x of qs) q.add(x);
  return q;
}

export function dismaxDump(dir: Directory): Record<string, Record<string, string>> {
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
        qs.set("nopos " + f, dm(0, new TermQuery(pt[0]!), new TermQuery(pt[1]!)));
      }
      if (nf >= 2) continue;
      const rs = runs(r, f);
      if (rs.length === 0) continue;
      nf++;
      const z = new Term(f, "zzzzzzzz");
      qs.set("missing " + f, dm(0, new TermQuery(z), new TermQuery(new Term(f, "zzzzzzzy"))));
      qs.set("single " + f, dm(0.5, new TermQuery(pt[0]!)));
      for (let ri = 0; ri < rs.length; ri++) {
        const ru = rs[ri]!;
        const k = f + "#" + ri + " ";
        const a = ru[0]!, bb = ru[1]!, c = ru[2]!;
        const d = ru.length > 3 ? ru[3]! : ru[0]!;
        for (const tb of [0, 0.1, 0.3, 1]) {
          const K = k + "tb" + Float.toString(tb) + " ";
          qs.set(K + "ab", dm(tb, new TermQuery(a), new TermQuery(bb)));
          qs.set(K + "abcd", dm(tb, new TermQuery(a), new TermQuery(bb), new TermQuery(c), new TermQuery(d)));
          qs.set(K + "aa", dm(tb, new TermQuery(a), new TermQuery(a)));
          qs.set(K + "az", dm(tb, new TermQuery(a), new TermQuery(z)));
          qs.set(K + "zz", dm(tb, new TermQuery(z), new TermQuery(z)));
          qs.set(K + "a", dm(tb, new TermQuery(a)));
          qs.set(K + "a^3", sbo(dm(tb, new TermQuery(a)), 3));
          qs.set(K + "ab^2", sbo(dm(tb, new TermQuery(a), new TermQuery(bb)), 2));
          qs.set(K + "boosted subs", dm(tb, sbo(new TermQuery(a), 2), sbo(new TermQuery(bb), 0.5), new TermQuery(c)));
          qs.set(K + "phrase", dm(tb, pq(0, 1, a, 0, bb, 1), new TermQuery(c)));
          qs.set(K + "phrase2", dm(tb, pq(2, 1, bb, 0, a, 1), pq(0, 1, c, 0, d, 1), new TermQuery(a)));
          qs.set(K + "bool", dm(tb, bq(0, false, 1, Occur.MUST, new TermQuery(a), Occur.SHOULD, new TermQuery(bb)), new TermQuery(c)));
          qs.set(K + "nest", dm(tb, dm(0.2, new TermQuery(a), new TermQuery(bb)), dm(0.7, new TermQuery(c), new TermQuery(d))));
          qs.set(K + "span", dm(tb, new SpanNearQuery([st(a), st(bb)], 3, false), st(c)));
          const at = cleanText(a.bytes());
          qs.set(K + "prefix", dm(tb, new PrefixQuery(new Term(f, cpPrefix(at === null ? "a" : at, 1))), new TermQuery(bb)));
          qs.set(K + "none", dm(tb, new MatchNoDocsQuery(), new TermQuery(a)));
          qs.set(K + "all", dm(tb, new MatchAllDocsQuery(), new TermQuery(a)));
        }
        qs.set(k + "none", new MatchNoDocsQuery());
        qs.set(k + "none^2", sbo(new MatchNoDocsQuery(), 2));
        qs.set(k + "bool none", bq(0, false, 1, Occur.SHOULD, new MatchNoDocsQuery(), Occur.SHOULD, new TermQuery(a)));
        qs.set(k + "bool must none", bq(0, false, 1, Occur.MUST, new MatchNoDocsQuery(), Occur.SHOULD, new TermQuery(a)));
        qs.set(k + "bool dm", bq(0, false, 1, Occur.MUST, dm(0.3, new TermQuery(a), new TermQuery(bb)), Occur.SHOULD, dm(0, new TermQuery(c), new TermQuery(d)), Occur.MUST_NOT, new TermQuery(z)));
        qs.set(k + "bool dm2", bq(0, false, 1, Occur.SHOULD, dm(0.3, new TermQuery(a), new TermQuery(bb)), Occur.SHOULD, dm(0.3, new TermQuery(a), new TermQuery(bb))));
      }
    }
    qs.set("empty", new DisjunctionMaxQuery(0.5));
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

// ---------------------------------------------------------------------------------------------
// sort
// ---------------------------------------------------------------------------------------------

function fv(o: unknown, t: SortFieldType | null): string {
  if (o === null || o === undefined) return "null";
  if (o instanceof BytesRef) {
    let sb = "B";
    for (let i = 0; i < o.length; i++) sb += (o.bytes[o.offset + i]! & 0xff).toString(16).padStart(2, "0");
    return sb;
  }
  switch (t) {
    case SortFieldType.LONG:
      return "L" + String(o);
    case SortFieldType.INT:
    case SortFieldType.DOC:
      return "I" + String(o);
    case SortFieldType.FLOAT:
    case SortFieldType.SCORE:
      return "F" + bits(o as number);
    case SortFieldType.DOUBLE:
      return "D" + (BigInt.asUintN(64, Double.doubleToLongBits(o as number))).toString(16);
    default:
      return "?" + String(o);
  }
}

function fhits(td: TopDocs): string {
  let sb = "total=" + td.totalHits + " max=" + bits(td.getMaxScore()) + " class=" + td.constructor.name + " hits=[";
  const sfs = td instanceof TopFieldDocs ? td.fields : null;
  for (let i = 0; i < td.scoreDocs.length; i++) {
    if (i > 0) sb += ",";
    const sd = td.scoreDocs[i]!;
    sb += sd.doc + ":" + bits(sd.score);
    if (sd instanceof FieldDoc) {
      sb += "{";
      const f = sd.fields;
      if (f !== null) {
        for (let j = 0; j < f.length; j++) {
          if (j > 0) sb += ";";
          const sf = sfs !== null ? sfs[j]! : null;
          sb += fv(f[j], sf === null ? null : sf instanceof SortedNumericSortField ? sf.getNumericType() : sf.getType());
        }
      }
      sb += "}";
    }
  }
  sb += "]";
  if (td instanceof TopFieldDocs) {
    sb += " sort=";
    for (const sf of td.fields) sb += sf.toString() + "|";
  }
  return sb;
}

function runSort(s: IndexSearcher, key: string, q: Query, sort: Sort, out: Map<string, string>): void {
  out.set(key + " sort", sort.toString() + " needsScores=" + sort.needsScores());
  out.set(key + " top5", tryOp(() => fhits(s.search(q, 5, sort))));
  out.set(key + " top5scores", tryOp(() => fhits(s.search(q, 5, sort, true, true))));
  out.set(key + " top5docscores", tryOp(() => fhits(s.search(q, 5, sort, true, false))));
  out.set(key + " top5max", tryOp(() => fhits(s.search(q, 5, sort, false, true))));
  out.set(key + " top1000", tryOp(() => fhits(s.search(q, 1000, sort))));
  out.set(
    key + " page2",
    tryOp(() => {
      const td = s.search(q, 3, sort);
      if (td.scoreDocs.length === 0) return "none";
      return fhits(s.searchAfter(td.scoreDocs[td.scoreDocs.length - 1]!, q, 4, sort));
    }),
  );
  out.set(
    key + " page2scores",
    tryOp(() => {
      const td = s.search(q, 3, sort, true, true);
      if (td.scoreDocs.length === 0) return "none";
      return fhits(s.searchAfter(td.scoreDocs[td.scoreDocs.length - 1]!, q, 4, sort, true, true));
    }),
  );
  out.set(
    key + " page3",
    tryOp(() => {
      const td = s.search(q, 3, sort);
      if (td.scoreDocs.length < 3) return "none";
      const p2 = s.searchAfter(td.scoreDocs[2]!, q, 3, sort);
      if (p2.scoreDocs.length === 0) return "none";
      return fhits(s.searchAfter(p2.scoreDocs[p2.scoreDocs.length - 1]!, q, 3, sort, true, false));
    }),
  );
  out.set(
    key + " collector",
    tryOp(() => {
      const c = TopFieldCollector.create(sort, 5, true, true, true);
      s.search(q, c);
      const c2 = TopFieldCollector.create(sort, 5, false, false, false);
      s.search(q, c2);
      return fhits(c.topDocs()) + " nofill=" + fhits(c2.topDocs()) + " page2=" + fhits(c.topDocs(2, 2));
    }),
  );
}

export function sortDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const dvm = new Map<string, DocValuesType>();
    const bad = new Set<string>();
    for (const ctx of r.leaves()) {
      for (const fi of ctx.reader().getFieldInfos()) {
        const t = fi.getDocValuesType();
        if (t === DocValuesType.NONE) continue;
        const old = dvm.get(fi.name);
        dvm.set(fi.name, t);
        if (old !== undefined && old !== t) bad.add(fi.name);
      }
    }
    for (const b of bad) dvm.delete(b);
    const dvs = [...dvm.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const dvString = "{" + dvs.map(([k, v]) => k + "=" + DocValuesType[v]).join(", ") + "}";
    let textField: string | null = null;
    for (const f of MultiFields.getFields(r)) {
      textField = f;
      break;
    }
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity()];
    const simNames = ["default", "bm25"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      out.set("dvfields", dvString);
      const queries: Query[] = [new MatchAllDocsQuery()];
      if (textField !== null) {
        const ts = pickTerms(r, textField);
        if (ts.length > 0) queries.push(new TermQuery(ts[Math.trunc(ts.length / 2)]!));
        if (ts.length >= 2)
          queries.push(bq(0, false, 1, Occur.SHOULD, new TermQuery(ts[0]!), Occur.SHOULD, new TermQuery(ts[ts.length - 1]!)));
      }
      let qi = 0;
      for (const q of queries) {
        const Q = "q" + qi++ + ":";
        runSort(s, Q + "relevance", q, Sort.RELEVANCE, out);
        runSort(s, Q + "indexorder", q, Sort.INDEXORDER, out);
        runSort(s, Q + "scoreThenDoc", q, new Sort(SortField.FIELD_SCORE, SortField.FIELD_DOC), out);
        runSort(s, Q + "docRev", q, new Sort(new SortField(null, SortFieldType.DOC, true)), out);
        let fi = 0;
        for (const [f, dt] of dvs) {
          if (fi >= 3) break;
          const F = Q + "f" + fi++ + ":";
          switch (dt) {
            case DocValuesType.NUMERIC:
              for (const t of [SortFieldType.LONG, SortFieldType.INT, SortFieldType.DOUBLE, SortFieldType.FLOAT]) {
                const T = F + SortFieldType[t] + ":";
                runSort(s, T + "asc", q, new Sort(new SortField(f, t)), out);
                runSort(s, T + "desc", q, new Sort(new SortField(f, t, true)), out);
                const mv = new SortField(f, t);
                mv.setMissingValue(
                  t === SortFieldType.LONG
                    ? 9223372036854775807n
                    : t === SortFieldType.INT
                      ? -2147483648
                      : t === SortFieldType.FLOAT
                        ? 1.5
                        : -2.5,
                );
                runSort(s, T + "missing", q, new Sort(mv), out);
                runSort(s, T + "multi", q, new Sort(new SortField(f, t, true), SortField.FIELD_DOC), out);
                runSort(s, T + "scoreFirst", q, new Sort(SortField.FIELD_SCORE, new SortField(f, t)), out);
              }
              break;
            case DocValuesType.SORTED:
            case DocValuesType.BINARY:
              for (const t of [SortFieldType.STRING, SortFieldType.STRING_VAL]) {
                if (t === SortFieldType.STRING && dt !== DocValuesType.SORTED) {
                  runSort(s, F + SortFieldType[t] + ":asc", q, new Sort(new SortField(f, t)), out);
                  continue;
                }
                const T = F + SortFieldType[t] + ":";
                runSort(s, T + "asc", q, new Sort(new SortField(f, t)), out);
                runSort(s, T + "desc", q, new Sort(new SortField(f, t, true)), out);
                const mv = new SortField(f, t);
                mv.setMissingValue(SortField.STRING_LAST);
                runSort(s, T + "last", q, new Sort(mv), out);
                runSort(s, T + "multi", q, new Sort(new SortField(f, t), SortField.FIELD_DOC), out);
                runSort(s, T + "descScore", q, new Sort(new SortField(f, t, true), SortField.FIELD_SCORE), out);
              }
              break;
            default:
              runSort(s, F + "wrongtype", q, new Sort(new SortField(f, SortFieldType.STRING)), out);
          }
        }
        runSort(s, Q + "nofield", q, new Sort(new SortField("nonexistent_field", SortFieldType.LONG)), out);
        runSort(s, Q + "nofieldstr", q, new Sort(new SortField("nonexistent_field", SortFieldType.STRING)), out);
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

export function sortmvDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const dvm = new Map<string, DocValuesType>();
    const bad = new Set<string>();
    for (const ctx of r.leaves()) {
      for (const fi of ctx.reader().getFieldInfos()) {
        const t = fi.getDocValuesType();
        if (t === DocValuesType.NONE) continue;
        const old = dvm.get(fi.name);
        dvm.set(fi.name, t);
        if (old !== undefined && old !== t) bad.add(fi.name);
      }
    }
    for (const b of bad) dvm.delete(b);
    const dvs = [...dvm.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const dvString = "{" + dvs.map(([k, v]) => k + "=" + DocValuesType[v]).join(", ") + "}";
    let textField: string | null = null;
    for (const f of MultiFields.getFields(r)) {
      textField = f;
      break;
    }
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity()];
    const simNames = ["default", "bm25"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      out.set("dvfields", dvString);
      const queries: Query[] = [new MatchAllDocsQuery()];
      if (textField !== null) {
        const ts = pickTerms(r, textField);
        if (ts.length > 0) queries.push(new TermQuery(ts[Math.trunc(ts.length / 2)]!));
        if (ts.length >= 2)
          queries.push(bq(0, false, 1, Occur.SHOULD, new TermQuery(ts[0]!), Occur.SHOULD, new TermQuery(ts[ts.length - 1]!)));
      }
      let qi = 0;
      for (const q of queries) {
        const Q = "q" + qi++ + ":";
        runSort(s, Q + "relevance", q, Sort.RELEVANCE, out);
        runSort(s, Q + "indexorder", q, Sort.INDEXORDER, out);
        runSort(s, Q + "scoreThenDoc", q, new Sort(SortField.FIELD_SCORE, SortField.FIELD_DOC), out);
        runSort(s, Q + "docRev", q, new Sort(new SortField(null, SortFieldType.DOC, true)), out);
        let fi = 0;
        for (const [f] of dvs) {
          if (fi >= 4) break;
          const F = Q + "f" + fi++ + ":";
          for (const sel of [SortedNumericSelectorType.MIN, SortedNumericSelectorType.MAX]) {
            for (const t of [SortFieldType.LONG, SortFieldType.INT, SortFieldType.DOUBLE, SortFieldType.FLOAT]) {
              const T = F + "sn" + sel + SortFieldType[t] + ":";
              runSort(s, T + "asc", q, new Sort(new SortedNumericSortField(f, t, false, sel)), out);
              runSort(s, T + "desc", q, new Sort(new SortedNumericSortField(f, t, true, sel)), out);
              const mv = new SortedNumericSortField(f, t, false, sel);
              mv.setMissingValue(t === SortFieldType.LONG ? -7n : t === SortFieldType.INT ? 2147483647 : t === SortFieldType.FLOAT ? 1.5 : -2.5);
              runSort(s, T + "missing", q, new Sort(mv), out);
              runSort(s, T + "multi", q, new Sort(new SortedNumericSortField(f, t, true, sel), SortField.FIELD_DOC), out);
            }
          }
          for (const sel of [SortedSetSelectorType.MIN, SortedSetSelectorType.MAX, SortedSetSelectorType.MIDDLE_MIN, SortedSetSelectorType.MIDDLE_MAX]) {
            const T = F + "ss" + sel + ":";
            runSort(s, T + "asc", q, new Sort(new SortedSetSortField(f, false, sel)), out);
            runSort(s, T + "desc", q, new Sort(new SortedSetSortField(f, true, sel)), out);
            const first = new SortedSetSortField(f, false, sel);
            first.setMissingValue(SortField.STRING_FIRST);
            runSort(s, T + "first", q, new Sort(first), out);
            const last = new SortedSetSortField(f, false, sel);
            last.setMissingValue(SortField.STRING_LAST);
            runSort(s, T + "last", q, new Sort(last), out);
            runSort(s, T + "multi", q, new Sort(new SortedSetSortField(f, true, sel), SortField.FIELD_SCORE, SortField.FIELD_DOC), out);
          }
        }
        try {
          const bad = new SortedSetSortField("x", false);
          bad.setMissingValue("nope");
          out.set(Q + "badmissing", "no exception");
        } catch (ex) {
          out.set(Q + "badmissing", "IAE:" + (ex as Error).message);
        }
        out.set(
          Q + "tostrings",
          new SortedSetSortField("a", true, SortedSetSelectorType.MIDDLE_MAX) +
            "|" +
            new SortedNumericSortField("a", SortFieldType.INT) +
            "|" +
            new SortedNumericSortField("a", SortFieldType.DOUBLE, true, SortedNumericSelectorType.MAX) +
            "|" +
            new SortedSetSortField("a", true).equals(new SortedSetSortField("a", true)) +
            new SortedNumericSortField("a", SortFieldType.INT).equals(new SortedNumericSortField("a", SortFieldType.LONG)),
        );
        runSort(s, Q + "nofield", q, new Sort(new SortField("nonexistent_field", SortFieldType.LONG)), out);
        runSort(s, Q + "nofieldstr", q, new Sort(new SortField("nonexistent_field", SortFieldType.STRING)), out);
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

function lr(s: IndexSearcher, key: string, f: string, lo: bigint | null, hi: bigint | null, il: boolean, iu: boolean, out: Map<string, string>): void {
  runQuery(s, key, DocValuesRangeQuery.newLongRange(f, lo, hi, il, iu), out);
}

function br(s: IndexSearcher, key: string, f: string, lo: BytesRef | null, hi: BytesRef | null, il: boolean, iu: boolean, out: Map<string, string>): void {
  runQuery(s, key, DocValuesRangeQuery.newBytesRefRange(f, lo, hi, il, iu), out);
}

export function dvqDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const dvm = new Map<string, DocValuesType>();
    const bad = new Set<string>();
    for (const ctx of r.leaves()) {
      for (const fi of ctx.reader().getFieldInfos()) {
        const t = fi.getDocValuesType();
        if (t === DocValuesType.NONE) continue;
        const old = dvm.get(fi.name);
        dvm.set(fi.name, t);
        if (old !== undefined && old !== t) bad.add(fi.name);
      }
    }
    for (const b of bad) dvm.delete(b);
    const dvs = [...dvm.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const dvString = "{" + dvs.map(([k, v]) => k + "=" + DocValuesType[v]).join(", ") + "}";
    let textField: string | null = null;
    for (const f of MultiFields.getFields(r)) {
      textField = f;
      break;
    }
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity()];
    const simNames = ["default", "bm25"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      out.set("dvfields", dvString);
      runQuery(s, "nofield:fieldvalue", new FieldValueQuery("nonexistent_field"), out);
      runQuery(s, "nofield:range", DocValuesRangeQuery.newLongRange("nonexistent_field", 1n, 5n, true, true), out);
      runQuery(s, "nofield:terms", new DocValuesTermsQuery("nonexistent_field", [new BytesRef("a")]), out);
      runQuery(s, "bothnull", DocValuesRangeQuery.newLongRange("x", null, null, true, true), out);
      if (textField !== null) {
        const ts = pickTerms(r, textField);
        if (ts.length > 0 && dvs.length > 0) {
          const f0 = dvs[0]![0];
          runQuery(s, "combo", bq(0, false, 1, Occur.MUST, new TermQuery(ts[Math.trunc(ts.length / 2)]!), Occur.MUST, new FieldValueQuery(f0)), out);
          runQuery(s, "comboNot", bq(0, false, 1, Occur.MUST, new TermQuery(ts[Math.trunc(ts.length / 2)]!), Occur.MUST_NOT, new FieldValueQuery(f0)), out);
        }
      }
      let fi = 0;
      for (const [f, t] of dvs) {
        if (fi >= 6) break;
        const F = "f" + fi++ + ":";
        out.set(F + "type", DocValuesType[t]!);
        runQuery(s, F + "fieldvalue", new FieldValueQuery(f), out);
        const boosted = new FieldValueQuery(f);
        boosted.setBoost(2.5);
        runQuery(s, F + "fvboost", boosted, out);
        runQuery(s, F + "bothnull", DocValuesRangeQuery.newLongRange(f, null, null, true, true), out);
        if (t === DocValuesType.NUMERIC || t === DocValuesType.SORTED_NUMERIC) {
          const vals: bigint[] = [];
          for (const ctx of r.leaves()) {
            const v = DocValues.getSortedNumeric(ctx.reader(), f);
            for (let d = 0; d < ctx.reader().maxDoc() && vals.length < 400; d++) {
              v.setDocument(d);
              const c = v.count();
              for (let i = 0; i < c; i++) vals.push(v.valueAt(i));
            }
          }
          if (vals.length === 0) continue;
          vals.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
          const min = vals[0]!;
          const med = vals[Math.trunc(vals.length / 2)]!;
          const max = vals[vals.length - 1]!;
          const LMIN = -(1n << 63n);
          const LMAX = (1n << 63n) - 1n;
          lr(s, F + "closed", f, min, max, true, true, out);
          lr(s, F + "open", f, min, max, false, false, out);
          lr(s, F + "lowerOnly", f, med, null, true, true, out);
          lr(s, F + "lowerOnlyEx", f, med, null, false, true, out);
          lr(s, F + "upperOnly", f, null, med, true, false, out);
          lr(s, F + "upperOnlyEx", f, null, med, true, true, out);
          lr(s, F + "point", f, med, med, true, true, out);
          lr(s, F + "pointOpen", f, med, med, false, true, out);
          lr(s, F + "empty", f, max, min, true, true, out);
          lr(s, F + "minEx", f, LMIN, LMIN, false, true, out);
          lr(s, F + "maxEx", f, LMAX, LMAX, true, false, out);
          lr(s, F + "all", f, LMIN, LMAX, true, true, out);
          const rq = DocValuesRangeQuery.newLongRange(f, min, med, true, true);
          rq.setBoost(3);
          runQuery(s, F + "boost", rq, out);
          runQuery(s, F + "bytesOnNumeric", DocValuesRangeQuery.newBytesRefRange(f, new BytesRef("a"), null, true, true), out);
        } else if (t === DocValuesType.SORTED || t === DocValuesType.SORTED_SET) {
          let b0: BytesRef | null = null;
          let bm: BytesRef | null = null;
          let bl: BytesRef | null = null;
          for (const ctx of r.leaves()) {
            const v = DocValues.getSortedSet(ctx.reader(), f);
            const n = v.getValueCount();
            if (n > 0) {
              b0 = BytesRef.deepCopyOf(v.lookupOrd(0));
              bm = BytesRef.deepCopyOf(v.lookupOrd(Math.trunc(n / 2)));
              bl = BytesRef.deepCopyOf(v.lookupOrd(n - 1));
              break;
            }
          }
          if (b0 === null || bm === null || bl === null) continue;
          const none = new BytesRef("zzz-none");
          br(s, F + "closed", f, b0, bl, true, true, out);
          br(s, F + "open", f, b0, bl, false, false, out);
          br(s, F + "lowerOnly", f, bm, null, true, true, out);
          br(s, F + "lowerOnlyEx", f, bm, null, false, true, out);
          br(s, F + "upperOnly", f, null, bm, true, false, out);
          br(s, F + "upperOnlyEx", f, null, bm, true, true, out);
          br(s, F + "point", f, bm, bm, true, true, out);
          br(s, F + "pointOpen", f, bm, bm, false, true, out);
          br(s, F + "empty", f, bl, b0, true, true, out);
          br(s, F + "absent", f, none, null, true, true, out);
          br(s, F + "absentLow", f, new BytesRef(""), b0, true, true, out);
          br(s, F + "absentBoth", f, new BytesRef("\u0001"), none, true, true, out);
          runQuery(s, F + "terms", new DocValuesTermsQuery(f, [bl, b0, none, bm]), out);
          runQuery(s, F + "termsDup", new DocValuesTermsQuery(f, [bm, bm, b0]), out);
          runQuery(s, F + "termsNone", new DocValuesTermsQuery(f, [none]), out);
          runQuery(s, F + "termsEmpty", new DocValuesTermsQuery(f, []), out);
          const tb = new DocValuesTermsQuery(f, [b0, bm]);
          tb.setBoost(1.5);
          runQuery(s, F + "termsBoost", tb, out);
          out.set(
            F + "termsEq",
            "" + new DocValuesTermsQuery(f, [b0, bm]).equals(new DocValuesTermsQuery(f, [bm, b0])) + new DocValuesTermsQuery(f, [b0]).equals(new DocValuesTermsQuery(f, [bm])),
          );
          out.set(
            F + "rangeEq",
            "" +
              DocValuesRangeQuery.newBytesRefRange(f, b0, bm, true, false).equals(DocValuesRangeQuery.newBytesRefRange(f, b0, bm, true, false)) +
              DocValuesRangeQuery.newBytesRefRange(f, b0, bm, true, false).equals(DocValuesRangeQuery.newBytesRefRange(f, b0, bm, true, true)),
          );
          const trq = new TermRangeQuery(f, b0, bm, true, true);
          trq.setRewriteMethod(new DocValuesRewriteMethod());
          runQuery(s, F + "mtqRange", trq, out);
          const trq2 = new TermRangeQuery(f, bm, null, false, true);
          trq2.setRewriteMethod(new DocValuesRewriteMethod());
          runQuery(s, F + "mtqRangeOpen", trq2, out);
          const pq1 = new PrefixQuery(new Term(f, new BytesRef(b0.bytes, b0.offset, Math.min(1, b0.length))));
          pq1.setRewriteMethod(new DocValuesRewriteMethod());
          runQuery(s, F + "mtqPrefix", pq1, out);
          const pq2 = new PrefixQuery(new Term(f, new BytesRef("zzz-none")));
          pq2.setRewriteMethod(new DocValuesRewriteMethod());
          runQuery(s, F + "mtqNone", pq2, out);
          const pq3 = new PrefixQuery(new Term(f, new BytesRef(bm.bytes, bm.offset, Math.min(2, bm.length))));
          pq3.setRewriteMethod(new DocValuesRewriteMethod());
          pq3.setBoost(2);
          runQuery(s, F + "mtqBoost", pq3, out);
          out.set(F + "rmEq", "" + new DocValuesRewriteMethod().equals(new DocValuesRewriteMethod()) + new DocValuesRewriteMethod().hashCode());
          runQuery(s, F + "numericOnString", DocValuesRangeQuery.newLongRange(f, 1n, 5n, true, true), out);
        }
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

function numVals(r: IndexReader, f: string): bigint[] {
  const vals: bigint[] = [];
  for (const ctx of r.leaves()) {
    const v = DocValues.getSortedNumeric(ctx.reader(), f);
    for (let d = 0; d < ctx.reader().maxDoc() && vals.length < 400; d++) {
      v.setDocument(d);
      const c = v.count();
      for (let i = 0; i < c; i++) vals.push(v.valueAt(i));
    }
  }
  vals.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return vals;
}

function strVals(r: IndexReader, f: string): BytesRef[] | null {
  for (const ctx of r.leaves()) {
    const v = DocValues.getSortedSet(ctx.reader(), f);
    const n = v.getValueCount();
    if (n > 0) return [BytesRef.deepCopyOf(v.lookupOrd(0)), BytesRef.deepCopyOf(v.lookupOrd(Math.trunc(n / 2))), BytesRef.deepCopyOf(v.lookupOrd(n - 1))];
  }
  return null;
}

export function filterDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const dvm = new Map<string, DocValuesType>();
    const bad = new Set<string>();
    for (const ctx of r.leaves()) {
      for (const fi of ctx.reader().getFieldInfos()) {
        const t = fi.getDocValuesType();
        if (t === DocValuesType.NONE) continue;
        const old = dvm.get(fi.name);
        dvm.set(fi.name, t);
        if (old !== undefined && old !== t) bad.add(fi.name);
      }
    }
    for (const b of bad) dvm.delete(b);
    const dvs = [...dvm.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    let textField: string | null = null;
    for (const f of MultiFields.getFields(r)) {
      textField = f;
      break;
    }
    const filters = new Map<string, Filter>();
    let ts: Term[] = [];
    if (textField !== null) {
      ts = pickTerms(r, textField);
      if (ts.length > 0) {
        const tm = ts[Math.trunc(ts.length / 2)]!;
        const t0 = ts[0]!;
        const tl = ts[ts.length - 1]!;
        filters.set("qw", new QueryWrapperFilter(new TermQuery(t0)));
        filters.set("qwAll", new QueryWrapperFilter(new MatchAllDocsQuery()));
        filters.set("qwBool", new QueryWrapperFilter(bq(0, false, 1, Occur.SHOULD, new TermQuery(t0), Occur.SHOULD, new TermQuery(tl))));
        filters.set("trf", new TermRangeFilter(textField, t0.bytes(), tl.bytes(), true, true));
        filters.set("trfOpen", new TermRangeFilter(textField, t0.bytes(), tl.bytes(), false, false));
        filters.set("trfLess", TermRangeFilter.Less(textField, tm.bytes()));
        filters.set("trfMore", TermRangeFilter.More(textField, tm.bytes()));
        filters.set("trfStr", TermRangeFilter.newStringRange(textField, null, null, true, true));
        const pb = tm.bytes();
        filters.set("prefix", new PrefixFilter(new Term(textField, new BytesRef(pb.bytes, pb.offset, Math.min(1, pb.length)))));
        filters.set("prefixNone", new PrefixFilter(new Term(textField, new BytesRef("zzz-none"))));
      }
      filters.set("noFieldPrefix", new PrefixFilter(new Term("nonexistent_field", "a")));
    }
    // numeric (prefix coded) fields
    let nf = 0;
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
      if (n < 5 || nf >= 2) continue;
      const P = "nrf" + nf++;
      const lo = vals[Math.trunc(n / 4)]!;
      const hi = vals[Math.trunc((3 * n) / 4)]!;
      if (isLong) {
        filters.set(P + "Closed", NumericRangeFilter.newLongRange(f, lo, hi, true, true));
        filters.set(P + "Open", NumericRangeFilter.newLongRange(f, 4, lo, hi, false, false));
        filters.set(P + "Lower", NumericRangeFilter.newLongRange(f, lo, null, true, true));
      } else {
        const i32 = (x: bigint): number => Number(BigInt.asIntN(32, x));
        filters.set(P + "Closed", NumericRangeFilter.newIntRange(f, i32(lo), i32(hi), true, true));
        filters.set(P + "Open", NumericRangeFilter.newIntRange(f, 4, i32(lo), i32(hi), false, false));
        filters.set(P + "Lower", NumericRangeFilter.newIntRange(f, i32(lo), null, true, true));
      }
    }
    let fi = 0;
    for (const [f, t] of dvs) {
      if (fi >= 4) break;
      const P = "dv" + fi++ + ":";
      filters.set(P + "fv", new FieldValueFilter(f));
      filters.set(P + "fvNeg", new FieldValueFilter(f, true));
      if (t === DocValuesType.NUMERIC || t === DocValuesType.SORTED_NUMERIC) {
        const vals = numVals(r, f);
        if (vals.length === 0) continue;
        const min = vals[0]!;
        const med = vals[Math.trunc(vals.length / 2)]!;
        const max = vals[vals.length - 1]!;
        const i32 = (x: bigint): number => Number(BigInt.asIntN(32, x));
        if (t === DocValuesType.NUMERIC) {
          filters.set(P + "long", DocValuesRangeFilter.newLongRange(f, min, max, true, true));
          filters.set(P + "longOpen", DocValuesRangeFilter.newLongRange(f, min, med, false, false));
          filters.set(P + "longLow", DocValuesRangeFilter.newLongRange(f, med, null, true, true));
          filters.set(P + "longUp", DocValuesRangeFilter.newLongRange(f, null, med, true, false));
          filters.set(P + "longPt", DocValuesRangeFilter.newLongRange(f, med, med, true, true));
          filters.set(P + "longEmpty", DocValuesRangeFilter.newLongRange(f, max, min, true, true));
          filters.set(P + "longMaxEx", DocValuesRangeFilter.newLongRange(f, (1n << 63n) - 1n, null, false, true));
          filters.set(P + "int", DocValuesRangeFilter.newIntRange(f, i32(min), i32(med), true, true));
          filters.set(P + "intOpen", DocValuesRangeFilter.newIntRange(f, i32(min), i32(med), false, false));
          filters.set(P + "intMaxEx", DocValuesRangeFilter.newIntRange(f, 2147483647, null, false, true));
          filters.set(P + "float", DocValuesRangeFilter.newFloatRange(f, Math.fround(-1e9), Math.fround(1e9), true, true));
          filters.set(P + "floatOpen", DocValuesRangeFilter.newFloatRange(f, 0.5, Infinity, false, false));
          filters.set(P + "floatInfEx", DocValuesRangeFilter.newFloatRange(f, Infinity, null, true, false));
          filters.set(P + "double", DocValuesRangeFilter.newDoubleRange(f, -1e18, 1e18, true, true));
          filters.set(P + "doubleOpen", DocValuesRangeFilter.newDoubleRange(f, null, 0.25, false, false));
          filters.set(P + "doubleInfEx", DocValuesRangeFilter.newDoubleRange(f, null, -Infinity, true, false));
          filters.set(P + "wrongType", DocValuesRangeFilter.newStringRange(f, "a", "z", true, true));
        }
      } else if (t === DocValuesType.SORTED || t === DocValuesType.SORTED_SET) {
        const sv = strVals(r, f);
        if (sv === null) continue;
        const none = new BytesRef("zzz-none");
        if (t === DocValuesType.SORTED) {
          filters.set(P + "bytes", DocValuesRangeFilter.newBytesRefRange(f, sv[0]!, sv[2]!, true, true));
          filters.set(P + "bytesOpen", DocValuesRangeFilter.newBytesRefRange(f, sv[0]!, sv[2]!, false, false));
          filters.set(P + "bytesLow", DocValuesRangeFilter.newBytesRefRange(f, sv[1]!, null, true, true));
          filters.set(P + "bytesUp", DocValuesRangeFilter.newBytesRefRange(f, null, sv[1]!, true, false));
          filters.set(P + "bytesAbsent", DocValuesRangeFilter.newBytesRefRange(f, none, null, true, true));
          filters.set(P + "bytesEmpty", DocValuesRangeFilter.newBytesRefRange(f, sv[2]!, sv[0]!, true, true));
          filters.set(P + "string", DocValuesRangeFilter.newStringRange(f, sv[0]!.utf8ToString(), sv[1]!.utf8ToString(), true, false));
          filters.set(P + "terms", new DocValuesTermsFilter(f, sv[2]!, sv[0]!, none, sv[1]!));
          filters.set(P + "termsNone", new DocValuesTermsFilter(f, none));
          filters.set(P + "termsEmpty", new DocValuesTermsFilter(f));
        } else {
          filters.set(P + "ords", DocTermOrdsRangeFilter.newBytesRefRange(f, sv[0]!, sv[2]!, true, true));
          filters.set(P + "ordsOpen", DocTermOrdsRangeFilter.newBytesRefRange(f, sv[0]!, sv[2]!, false, false));
          filters.set(P + "ordsLow", DocTermOrdsRangeFilter.newBytesRefRange(f, sv[1]!, null, true, true));
          filters.set(P + "ordsUp", DocTermOrdsRangeFilter.newBytesRefRange(f, null, sv[1]!, true, false));
          filters.set(P + "ordsAbsent", DocTermOrdsRangeFilter.newBytesRefRange(f, none, null, true, true));
          filters.set(P + "ordsEmpty", DocTermOrdsRangeFilter.newBytesRefRange(f, sv[2]!, sv[0]!, true, true));
        }
      }
    }
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity()];
    const simNames = ["default", "bm25"];
    const strats = [
      FilteredQuery.RANDOM_ACCESS_FILTER_STRATEGY,
      FilteredQuery.LEAP_FROG_FILTER_FIRST_STRATEGY,
      FilteredQuery.LEAP_FROG_QUERY_FIRST_STRATEGY,
      FilteredQuery.QUERY_FIRST_FILTER_STRATEGY,
    ];
    const stratNames = ["ra", "lfFilterFirst", "lfQueryFirst", "queryFirst"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      out.set("filters", "[" + [...filters.keys()].join(", ") + "]");
      const queries: Query[] = [new MatchAllDocsQuery()];
      if (ts.length > 0) {
        queries.push(new TermQuery(ts[Math.trunc(ts.length / 2)]!));
        if (ts.length >= 2) queries.push(bq(0, false, 1, Occur.SHOULD, new TermQuery(ts[0]!), Occur.SHOULD, new TermQuery(ts[ts.length - 1]!)));
      }
      for (const [name, flt] of filters) {
        const K = name + ":";
        runQuery(s, K + "raw", flt, out);
        let qi = 0;
        for (const q of queries) {
          const Q = K + "q" + qi++ + ":";
          for (let sti = 0; sti < strats.length; sti++) {
            if (qi === 1 && sti > 0) continue;
            runQuery(s, Q + stratNames[sti], new FilteredQuery(q, flt, strats[sti]!), out);
          }
        }
        const boosted = new FilteredQuery(queries[queries.length - 1]!, flt);
        boosted.setBoost(2.5);
        runQuery(s, K + "boost", boosted, out);
        out.set(
          K + "eq",
          "" +
            flt.equals(flt) +
            flt.equals(new MatchAllDocsQuery()) +
            new FilteredQuery(queries[0]!, flt).equals(new FilteredQuery(queries[0]!, flt)) +
            new FilteredQuery(queries[0]!, flt).equals(new FilteredQuery(queries[0]!, flt, FilteredQuery.QUERY_FIRST_FILTER_STRATEGY)),
        );
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

class GoldenQR extends QueryRescorer {
  static readonly javaClassName = "org.apache.lucene.index.GoldenSearch$GoldenQR";
  constructor(q: Query) {
    super(q);
  }
  protected combine(fp: number, m: boolean, sp: number): number {
    return Math.fround(Math.fround(fp * 0.5) + (m ? Math.fround(sp * 3) : -1));
  }
}

export function collDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const dvm = new Map<string, DocValuesType>();
    const bad = new Set<string>();
    for (const ctx of r.leaves()) {
      for (const fi of ctx.reader().getFieldInfos()) {
        const t = fi.getDocValuesType();
        if (t === DocValuesType.NONE) continue;
        const old = dvm.get(fi.name);
        dvm.set(fi.name, t);
        if (old !== undefined && old !== t) bad.add(fi.name);
      }
    }
    for (const b of bad) dvm.delete(b);
    const dvs = [...dvm.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    let numField: string | null = null;
    let setField: string | null = null;
    for (const [k, v] of dvs) {
      if (numField === null && v === DocValuesType.NUMERIC) numField = k;
      if (setField === null && v === DocValuesType.SORTED_SET) setField = k;
    }
    let textField: string | null = null;
    for (const f of MultiFields.getFields(r)) {
      textField = f;
      break;
    }
    const sims: Similarity[] = [new DefaultSimilarity(), new BM25Similarity()];
    const simNames = ["default", "bm25"];
    for (let si = 0; si < sims.length; si++) {
      const s = new IndexSearcher(r);
      s.setSimilarity(sims[si]!);
      const out = new Map<string, string>();
      out.set("similarity", sims[si]!.toString());
      const queries: Query[] = [new MatchAllDocsQuery()];
      let ts: Term[] = [];
      if (textField !== null) {
        ts = pickTerms(r, textField);
        if (ts.length > 0) queries.push(new TermQuery(ts[Math.trunc(ts.length / 2)]!));
        if (ts.length >= 2) queries.push(bq(0, false, 1, Occur.SHOULD, new TermQuery(ts[0]!), Occur.SHOULD, new TermQuery(ts[ts.length - 1]!)));
      }
      const zero = new ConstantScoreQuery(queries[queries.length - 1]!);
      zero.setBoost(0);
      queries.push(zero);
      let qi = 0;
      for (const q of queries) {
        const Q = "q" + qi++ + ":";
        out.set(
          Q + "multi",
          tryOp(() => {
            const a = TopScoreDocCollector.create(5);
            const b = new TotalHitCountCollector();
            const c = TopScoreDocCollector.create(3);
            const m = MultiCollector.wrap(a, null, b, c);
            s.search(q, m);
            return hits(a.topDocs()) + " count=" + b.getTotalHits() + " c=" + hits(c.topDocs()) + " needs=" + m.needsScores() + " same=" + (MultiCollector.wrap(null, b) === b) + " " + (MultiCollector.wrap(b, null) === b);
          }),
        );
        out.set(
          Q + "multiNoScore",
          tryOp(() => {
            const b = new TotalHitCountCollector();
            const c = new TotalHitCountCollector();
            const m = MultiCollector.wrap([b, c]);
            s.search(q, m);
            return b.getTotalHits() + " " + c.getTotalHits() + " needs=" + m.needsScores();
          }),
        );
        out.set(Q + "multiNone", tryOp(() => "" + MultiCollector.wrap(null, null)));
        out.set(
          Q + "positive",
          tryOp(() => {
            const a = TopScoreDocCollector.create(10);
            const p = new PositiveScoresOnlyCollector(a);
            s.search(q, p);
            return hits(a.topDocs()) + " needs=" + p.needsScores();
          }),
        );
        for (const cs of [true, false]) {
          out.set(
            Q + "cache" + cs,
            tryOp(() => {
              const a = TopScoreDocCollector.create(5);
              const cc = CachingCollector.create(a, cs, 50);
              s.search(q, cc);
              let res = hits(a.topDocs()) + " cached=" + cc.isCached();
              if (cs) {
                const b = TopScoreDocCollector.create(4);
                cc.replay(b);
                res += " replay=" + hits(b.topDocs());
              }
              const t = new TotalHitCountCollector();
              if (!cs) {
                cc.replay(t);
                res += " replayCount=" + t.getTotalHits();
              }
              return res;
            }),
          );
          out.set(
            Q + "cacheSmall" + cs,
            tryOp(() => {
              const a = new TotalHitCountCollector();
              const cc = CachingCollector.createDocs(a, cs, 3);
              s.search(q, cc);
              const res = "count=" + a.getTotalHits() + " cached=" + cc.isCached();
              const t = new TotalHitCountCollector();
              cc.replay(t);
              return res + " replayCount=" + t.getTotalHits();
            }),
          );
          out.set(
            Q + "cacheStandalone" + cs,
            tryOp(() => {
              const cc = CachingCollector.create(cs, 10);
              s.search(q, cc);
              const b = TopScoreDocCollector.create(4);
              const t = new TotalHitCountCollector();
              cc.replay(cs ? b : t);
              return "cached=" + cc.isCached() + " " + (cs ? hits(b.topDocs()) : "" + t.getTotalHits());
            }),
          );
        }
        out.set(
          Q + "timeLimit",
          tryOp(() => {
            let res = "";
            for (let greedy = 0; greedy < 2; greedy++) {
              const clock = Counter.newCounter();
              const n = [0];
              const inner = new (class extends SimpleCollector {
                collect(_doc: number): void {
                  n[0]!++;
                  clock.addAndGet(1);
                }
                needsScores(): boolean {
                  return false;
                }
              })();
              const tl = new TimeLimitingCollector(inner, clock, 3);
              tl.setGreedy(greedy === 1);
              try {
                s.search(q, tl);
                res += "done n=" + n[0];
              } catch (e) {
                if (!(e instanceof TimeExceededException)) throw e;
                res += "exceeded n=" + n[0] + " allowed=" + e.getTimeAllowed() + " elapsed=" + e.getTimeElapsed() + " last=" + e.getLastDocCollected() + " msg=" + e.message;
              }
              res += " greedy=" + tl.isGreedy() + ";";
            }
            return res;
          }),
        );
        const td = s.search(q, 20);
        if (td.scoreDocs.length > 0) {
          const r2: Query = ts.length === 0 ? new MatchAllDocsQuery() : new TermQuery(ts[0]!);
          out.set(Q + "qrescore", tryOp(() => hits(QueryRescorer.rescore(s, td, r2, 2.0, 5))));
          out.set(Q + "qrescoreAll", tryOp(() => hits(QueryRescorer.rescore(s, td, r2, 0.1, 100))));
          out.set(
            Q + "qrescoreCustom",
            tryOp(() => {
              const qr = new GoldenQR(r2);
              const rd = qr.rescore(s, td, 7);
              const top = td.scoreDocs[td.scoreDocs.length - 1]!;
              const fe = s.explain(q, top.doc);
              return hits(rd) + "\n" + qr.explain(s, fe, top.doc) + "\n" + qr.explain(s, fe, 0);
            }),
          );
          const sorts: Sort[] =
            numField !== null
              ? [new Sort(new SortField(numField, SortFieldType.LONG, true)), new Sort(SortField.FIELD_SCORE, new SortField(numField, SortFieldType.LONG)), Sort.INDEXORDER]
              : [Sort.INDEXORDER, new Sort(new SortField(null, SortFieldType.DOC, true)), Sort.RELEVANCE];
          for (let i = 0; i < sorts.length; i++) {
            const so = sorts[i]!;
            out.set(
              Q + "sortRescore" + i,
              tryOp(() => {
                const sr = new SortRescorer(so);
                const rd = sr.rescore(s, td, 6);
                const top = td.scoreDocs[td.scoreDocs.length - 1]!;
                const fe = s.explain(q, top.doc);
                return fhits(rd) + "\n" + sr.explain(s, fe, top.doc);
              }),
            );
          }
        }
      }
      // NGramPhraseQuery
      if (textField !== null) {
        const rs = runs(r, textField);
        let ri = 0;
        for (const ru of rs) {
          if (ri >= 3) break;
          for (const n of [1, 2, 3]) {
            for (const slop of [0, 1]) {
              for (const len of [2, 3, 4]) {
                if (ru.length < len) continue;
                const nq = new NGramPhraseQuery(n);
                nq.setSlop(slop);
                for (let i = 0; i < len; i++) nq.add(ru[i]!);
                const K = "ngram" + ri + ":n" + n + "s" + slop + "l" + len;
                out.set(K + " rewrite", tryOp(() => nq.rewrite(r).toString() + " " + nq.rewrite(r).constructor.name));
                runQuery(s, K, nq, out);
              }
            }
          }
          const gap = new NGramPhraseQuery(2);
          gap.add(ru[0]!, 0);
          gap.add(ru[1]!, 2);
          gap.add(ru[2]!, 3);
          runQuery(s, "ngram" + ri + ":gap", gap, out);
          const mk = (n: number): NGramPhraseQuery => {
            const x = new NGramPhraseQuery(n);
            x.add(ru[0]!);
            x.add(ru[1]!);
            x.add(ru[2]!);
            x.setBoost(3);
            return x;
          };
          out.set("ngram" + ri + ":eq", "" + mk(2).equals(mk(2)) + mk(2).equals(mk(3)) + mk(2).equals(new PhraseQuery()));
          ri++;
        }
      }
      // DocTermOrdsRewriteMethod
      if (setField !== null) {
        const sv = strVals(r, setField);
        if (sv !== null) {
          const pq = new PrefixQuery(new Term(setField, new BytesRef(sv[1]!.bytes, sv[1]!.offset, Math.min(1, sv[1]!.length))));
          pq.setRewriteMethod(new DocTermOrdsRewriteMethod());
          runQuery(s, "dtor:prefix", pq, out);
          const trq = new TermRangeQuery(setField, sv[0]!, sv[2]!, true, false);
          trq.setRewriteMethod(new DocTermOrdsRewriteMethod());
          runQuery(s, "dtor:range", trq, out);
          out.set("dtor:eq", "" + new DocTermOrdsRewriteMethod().equals(new DocTermOrdsRewriteMethod()) + new DocTermOrdsRewriteMethod().equals(new DocValuesRewriteMethod()) + new DocTermOrdsRewriteMethod().hashCode());
        }
      }
      res[simNames[si]!] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
    }
  } finally {
    r.close();
  }
  return res;
}

/** query parser end to end (mirror of GoldenSearch.qpDump): text -> Query -> search on every index */
export function qpSearchDump(dir: Directory): Record<string, Record<string, string>> {
  if (!DirectoryReader.indexExists(dir)) return {};
  const res: Record<string, Record<string, string>> = {};
  const r = DirectoryReader.open(dir);
  try {
    const s = new IndexSearcher(r);
    const out = new Map<string, string>();
    let nf = 0;
    for (const f of MultiFields.getFields(r)) {
      if (nf++ >= 3) break;
      const pt = pickTerms(r, f);
      if (pt.length === 0) continue;
      const kp = new QueryParser(f, new KeywordAnalyzer());
      const sp = new QueryParser(f, new StandardAnalyzer());
      const t0 = QueryParser.escape(pt[0]!.text());
      const t1 = QueryParser.escape(pt[pt.length > 1 ? 1 : 0]!.text());
      const t2 = QueryParser.escape(pt[pt.length - 1]!.text());
      const raw0 = pt[0]!.text();
      const pre = QueryParser.escape(raw0.substring(0, Math.min(2, raw0.length)));
      const qs = [
        t0, "+" + t0 + " -" + t1, t0 + " " + t1 + " " + t2, t0 + " AND " + t1, '"' + t0 + " " + t1 + '"', '"' + t0 + " " + t1 + '"~3',
        pre + "*", pre + "?*", t0 + "~", t0 + "~1", "[" + t0 + " TO " + t2 + "]", "{" + t0 + " TO " + t2 + "}", "[* TO " + t1 + "]",
        "(" + t0 + " OR " + t1 + ")^2 " + t2, f + ":" + t0 + "^3", "-" + t0 + " " + t1, "*:*", f + ":*", "/" + pre + ".*/",
        "the quick brown fox", "NOT the", "foo bar baz AND qux",
      ];
      for (let i = 0; i < qs.length; i++) {
        const q = qs[i]!;
        out.set(f + " #" + i + " kw parse", tryOp(() => { const pq = kp.parse(q); return pq.constructor.name + "|" + pq.toString(f); }));
        out.set(f + " #" + i + " std parse", tryOp(() => { const pq = sp.parse(q); return pq.constructor.name + "|" + pq.toString(f); }));
        try { runQuery(s, f + " #" + i + " kw", kp.parse(q), out); } catch (t) { out.set(f + " #" + i + " kw run", "EX:" + ex(t)); }
        try { runQuery(s, f + " #" + i + " std", sp.parse(q), out); } catch (t) { out.set(f + " #" + i + " std run", "EX:" + ex(t)); }
      }
    }
    res["default"] = Object.fromEntries([...out].map(([k, v]) => [k, sh(v)]));
  } finally {
    r.close();
  }
  return res;
}
