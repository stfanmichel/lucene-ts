package org.apache.lucene.index;

import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;

import org.apache.lucene.search.*;
import org.apache.lucene.search.spans.*;
import org.apache.lucene.search.similarities.BM25Similarity;
import org.apache.lucene.search.similarities.DefaultSimilarity;
import org.apache.lucene.search.similarities.Similarity;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.BytesRef;
import org.apache.lucene.util.Counter;
import org.apache.lucene.util.NumericUtils;
import org.apache.lucene.util.automaton.Automaton;
import org.apache.lucene.util.automaton.LevenshteinAutomata;
import org.apache.lucene.util.automaton.RegExp;

/**
 * dump DIR... : what the ORIGINAL IndexSearcher returns for a family of queries on every index (scores as float bits).
 * Only the query families the TypeScript port has implemented are exercised (see the {@code families} property).
 */
public class GoldenSearch {
  static String ex(Throwable t) { return t.getClass().getSimpleName() + ":" + GoldenSegments.stripResource(t.getMessage()); }

  static String bits(float f) { return Integer.toHexString(Float.floatToIntBits(f)); }

  static String hits(TopDocs td) {
    StringBuilder sb = new StringBuilder();
    sb.append("total=").append(td.totalHits).append(" max=").append(bits(td.getMaxScore())).append(" hits=[");
    for (int i = 0; i < td.scoreDocs.length; i++) {
      if (i > 0) sb.append(',');
      sb.append(td.scoreDocs[i].doc).append(':').append(bits(td.scoreDocs[i].score));
    }
    return sb.append(']').toString();
  }

  static final boolean FULL = System.getProperty("search.full") != null;

  /** long values are replaced by "H:length:crc32" (the goldens would be tens of megabytes otherwise) */
  static String sh(String s) {
    if (FULL || s.length() <= 160) return s;
    java.util.zip.CRC32 c = new java.util.zip.CRC32();
    c.update(s.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    return "H:" + s.length() + ":" + c.getValue();
  }

  interface Op { String run() throws Exception; }

  static String tryOp(Op op) {
    try { return op.run(); } catch (Throwable t) { return "EX:" + ex(t); }
  }

  /** every query is run through all the search entry points */
  static void runQuery(IndexSearcher s, String key, Query q, java.util.Map<String, String> out) {
    out.put(key + " top10", tryOp(() -> hits(s.search(q, 10))));
    out.put(key + " top1000", tryOp(() -> hits(s.search(q, 1000))));
    out.put(key + " count", tryOp(() -> "" + s.count(q)));
    out.put(key + " toString", q.toString());
    out.put(key + " after", tryOp(() -> {
      TopDocs td = s.search(q, 3);
      if (td.scoreDocs.length == 0) return "none";
      return hits(s.searchAfter(td.scoreDocs[0], q, 3));
    }));
    out.put(key + " explain", tryOp(() -> {
      TopDocs td = s.search(q, 2);
      StringBuilder sb = new StringBuilder();
      for (ScoreDoc sd : td.scoreDocs) {
        Explanation e = s.explain(q, sd.doc);
        sb.append(sd.doc).append(':').append(e.isMatch()).append(':').append(bits(e.getValue())).append('\n').append(e.toString().replaceAll("@[0-9a-f]+", "@H"));
      }
      return sb.toString();
    }));
    out.put(key + " explainMiss", tryOp(() -> {
      Explanation e = s.explain(q, s.getIndexReader().maxDoc() - 1);
      return e.isMatch() + ":" + bits(e.getValue()) + "\n" + e;
    }));
    out.put(key + " collector", tryOp(() -> {
      TopScoreDocCollector c = TopScoreDocCollector.create(5);
      s.search(q, c);
      TotalHitCountCollector t = new TotalHitCountCollector();
      s.search(q, t);
      return hits(c.topDocs()) + " count=" + t.getTotalHits() + " page2=" + hits(c.topDocs(2, 2));
    }));
  }

  static List<Term> pickTerms(IndexReader r, String field) throws Exception {
    List<Term> all = new ArrayList<>();
    Terms terms = MultiFields.getTerms(r, field);
    if (terms == null) return all;
    TermsEnum te = terms.iterator();
    BytesRef b;
    while ((b = te.next()) != null && all.size() < 20000) all.add(new Term(field, BytesRef.deepCopyOf(b)));
    List<Term> picked = new ArrayList<>();
    int n = all.size();
    if (n == 0) return picked;
    int[] idx = {0, n / 2, n - 1};
    for (int i : idx) if (!picked.contains(all.get(i))) picked.add(all.get(i));
    return picked;
  }


  /** query parser end to end: text -> Query -> search on every index */
  static String qpDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      IndexSearcher s = new IndexSearcher(r);
      java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
      List<String> fields = new ArrayList<>();
      for (String f : MultiFields.getFields(r)) fields.add(f);
      int nf = 0;
      for (String f : fields) {
        if (nf++ >= 3) break;
        List<Term> pt = pickTerms(r, f);
        if (pt.isEmpty()) continue;
        org.apache.lucene.queryparser.classic.QueryParser kp = new org.apache.lucene.queryparser.classic.QueryParser(f, new org.apache.lucene.analysis.core.KeywordAnalyzer());
        org.apache.lucene.queryparser.classic.QueryParser sp = new org.apache.lucene.queryparser.classic.QueryParser(f, new org.apache.lucene.analysis.standard.StandardAnalyzer());
        String t0 = org.apache.lucene.queryparser.classic.QueryParser.escape(pt.get(0).text());
        String t1 = org.apache.lucene.queryparser.classic.QueryParser.escape(pt.get(pt.size() > 1 ? 1 : 0).text());
        String t2 = org.apache.lucene.queryparser.classic.QueryParser.escape(pt.get(pt.size() - 1).text());
        String raw0 = pt.get(0).text();
        String pre = org.apache.lucene.queryparser.classic.QueryParser.escape(raw0.substring(0, Math.min(2, raw0.length())));
        String[] qs = {
          t0, "+" + t0 + " -" + t1, t0 + " " + t1 + " " + t2, t0 + " AND " + t1, "\"" + t0 + " " + t1 + "\"", "\"" + t0 + " " + t1 + "\"~3",
          pre + "*", pre + "?*", t0 + "~", t0 + "~1", "[" + t0 + " TO " + t2 + "]", "{" + t0 + " TO " + t2 + "}", "[* TO " + t1 + "]",
          "(" + t0 + " OR " + t1 + ")^2 " + t2, f + ":" + t0 + "^3", "-" + t0 + " " + t1, "*:*", f + ":*", "/" + pre + ".*/",
          "the quick brown fox", "NOT the", "foo bar baz AND qux",
        };
        for (int i = 0; i < qs.length; i++) {
          final String q = qs[i];
          out.put(f + " #" + i + " kw parse", tryOp(() -> { Query pq = kp.parse(q); return pq.getClass().getSimpleName() + "|" + pq.toString(f); }));
          out.put(f + " #" + i + " std parse", tryOp(() -> { Query pq = sp.parse(q); return pq.getClass().getSimpleName() + "|" + pq.toString(f); }));
          try { runQuery(s, f + " #" + i + " kw", kp.parse(q), out); } catch (Throwable t) { out.put(f + " #" + i + " kw run", "EX:" + ex(t)); }
          try { runQuery(s, f + " #" + i + " std", sp.parse(q), out); } catch (Throwable t) { out.put(f + " #" + i + " std run", "EX:" + ex(t)); }
        }
      }
      sb.append(GoldenSegments.js("default")).append(":{");
      boolean f2 = true;
      for (java.util.Map.Entry<String, String> e : out.entrySet()) {
        if (!f2) sb.append(',');
        f2 = false;
        sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
      }
      sb.append('}');
    }
    return sb.append('}').toString();
  }

  static String searchDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0f, 0.3f)};
      String[] simNames = {"default", "bm25", "bm25b"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        out.put("stats", "maxDoc=" + r.maxDoc());
        runQuery(s, "matchall", new MatchAllDocsQuery(), out);
        MatchAllDocsQuery boosted = new MatchAllDocsQuery();
        boosted.setBoost(3.5f);
        runQuery(s, "matchall^3.5", boosted, out);
        List<String> fields = new ArrayList<>();
        for (String f : MultiFields.getFields(r)) fields.add(f);
        for (String f : fields) {
          out.put(f + " collectionStats", tryOp(() -> {
            CollectionStatistics cs = s.collectionStatistics(f);
            return cs.maxDoc() + "," + cs.docCount() + "," + cs.sumTotalTermFreq() + "," + cs.sumDocFreq();
          }));
          for (Term t : pickTerms(r, f)) {
            runQuery(s, "term " + f + ":" + t.text(), new TermQuery(t), out);
          }
          List<Term> pt = pickTerms(r, f);
          if (!pt.isEmpty()) {
            TermQuery bq = new TermQuery(pt.get(0));
            bq.setBoost(2.5f);
            runQuery(s, "term^2.5 " + f + ":" + pt.get(0).text(), bq, out);
          }
          runQuery(s, "missing " + f + ":zzzzzzzz", new TermQuery(new Term(f, "zzzzzzzz")), out);
        }
        runQuery(s, "nofield", new TermQuery(new Term("nofield", "x")), out);
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static BooleanQuery bq(int min, boolean noCoord, float boost, Object... cl) {
    BooleanQuery q = new BooleanQuery(noCoord);
    for (int i = 0; i < cl.length; i += 2) q.add((Query) cl[i + 1], (BooleanClause.Occur) cl[i]);
    if (min > 0) q.setMinimumNumberShouldMatch(min);
    if (boost != 1f) q.setBoost(boost);
    return q;
  }

  /** direct Scorer iteration (nextDoc then advance) with and without scores */
  static void scan(IndexSearcher s, String key, Query q, java.util.Map<String, String> out) {
    for (boolean needsScores : new boolean[] {true, false}) {
      out.put(key + " scan" + needsScores, tryOp(() -> {
        Weight w = s.createNormalizedWeight(q, needsScores);
        StringBuilder sb = new StringBuilder();
        for (LeafReaderContext ctx : s.getIndexReader().leaves()) {
          Scorer sc = w.scorer(ctx, ctx.reader().getLiveDocs());
          sb.append('[').append(ctx.docBase).append(sc == null ? ":null" : ":");
          if (sc != null) {
            int n = 0;
            int d;
            while ((d = sc.nextDoc()) != DocIdSetIterator.NO_MORE_DOCS && n++ < 40) {
              sb.append(d).append('f').append(sc.freq()).append('/').append(needsScores ? bits(sc.score()) : "").append(' ');
            }
            Scorer sc2 = w.scorer(ctx, ctx.reader().getLiveDocs());
            sb.append(" adv:");
            int t = 0;
            n = 0;
            while (n++ < 40) {
              d = sc2.advance(t);
              if (d == DocIdSetIterator.NO_MORE_DOCS) break;
              sb.append(d).append('/').append(needsScores ? bits(sc2.score()) : "").append(' ');
              t = d + 3;
            }
          }
          sb.append(']');
        }
        return sb.toString();
      }));
    }
  }

  static String boolDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      List<Term> ts = new ArrayList<>();
      String firstField = null;
      for (String f : MultiFields.getFields(r)) {
        if (firstField == null) firstField = f;
        for (Term t : pickTerms(r, f)) if (ts.size() < 6) ts.add(t);
      }
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0f, 0.3f)};
      String[] simNames = {"default", "bm25", "bm25b"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        if (!ts.isEmpty()) {
          int n = ts.size();
          Query A = new TermQuery(ts.get(0)), B = new TermQuery(ts.get(1 % n)), C = new TermQuery(ts.get(2 % n)), D = new TermQuery(ts.get(3 % n));
          Query M = new TermQuery(new Term(firstField, "zzzzzzzz"));
          TermQuery A3 = new TermQuery(ts.get(0));
          A3.setBoost(3f);
          BooleanClause.Occur MU = BooleanClause.Occur.MUST, SH = BooleanClause.Occur.SHOULD, MN = BooleanClause.Occur.MUST_NOT, FI = BooleanClause.Occur.FILTER;
          java.util.Map<String, Query> qs = new java.util.LinkedHashMap<>();
          qs.put("q01", bq(0, false, 1f, SH, A, SH, B));
          qs.put("q02", bq(0, false, 1f, SH, A, SH, B, SH, C));
          qs.put("q03", bq(0, false, 1f, MU, A, MU, B));
          qs.put("q04", bq(0, false, 1f, MU, A, SH, B));
          qs.put("q05", bq(0, false, 1f, MU, A, MN, B));
          qs.put("q06", bq(0, false, 1f, SH, A, SH, B, MN, C));
          qs.put("q07", bq(0, false, 1f, FI, A, SH, B));
          qs.put("q08", bq(0, false, 1f, FI, A, MU, B));
          qs.put("q09", bq(0, false, 1f, MU, A, SH, B, SH, C));
          qs.put("q10", bq(2, false, 1f, SH, A, SH, B, SH, C));
          qs.put("q11", bq(2, false, 1f, SH, A, SH, B, SH, C, SH, D, SH, M));
          qs.put("q12", bq(3, false, 1f, SH, A, SH, B, SH, C, SH, D));
          qs.put("q13", bq(0, true, 1f, SH, A, SH, B));
          qs.put("q14", bq(1, false, 1f, MU, A, SH, B, SH, C));
          qs.put("q15", bq(1, false, 1f, MU, A, SH, B));
          qs.put("q16", bq(0, false, 1f, SH, bq(0, false, 1f, SH, A, SH, B), MU, bq(0, false, 2.5f, SH, C, SH, M)));
          qs.put("q17", bq(0, false, 1.7f, SH, A, SH, B));
          qs.put("q18", bq(0, false, 1f, MN, A));
          qs.put("q19", bq(0, false, 1f));
          qs.put("q20", bq(0, false, 1f, FI, A));
          qs.put("q21", bq(0, false, 1f, SH, A, SH, A));
          qs.put("q22", bq(0, false, 1f, MU, A, MN, B, MN, C));
          qs.put("q23", bq(0, false, 1f, MU, A, SH, M));
          qs.put("q24", bq(0, false, 1f, MU, M, SH, A));
          qs.put("q25", bq(0, false, 1f, MU, new MatchAllDocsQuery(), MN, A));
          qs.put("q26", bq(0, true, 1f, MU, A, MU, B, SH, C, SH, D));
          qs.put("q27", bq(0, false, 1f, SH, A, SH, B, SH, C, SH, D, MN, M));
          qs.put("q28", bq(3, false, 1f, SH, A, SH, B, SH, C));
          qs.put("q29", bq(2, false, 1f, MU, A, FI, B, SH, C, SH, D));
          qs.put("q30", bq(0, false, 2f, SH, A));
          qs.put("q31", bq(0, false, 1f, SH, A3, SH, B));
          qs.put("q32", bq(0, false, 1f, MU, A, MU, B, MU, C, MN, D));
          qs.put("q33", bq(2, true, 1f, SH, A, SH, B, SH, C, SH, D));
          qs.put("q34", bq(0, false, 1f, MU, bq(0, false, 1f, SH, A, SH, B, SH, C), MU, bq(0, false, 1f, SH, C, SH, D)));
          for (java.util.Map.Entry<String, Query> e : qs.entrySet()) {
            runQuery(s, e.getKey(), e.getValue(), out);
            scan(s, e.getKey(), e.getValue(), out);
          }
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static PhraseQuery pq(int slop, float boost, Object... tp) {
    PhraseQuery q = new PhraseQuery();
    for (int i = 0; i < tp.length; i += 2) q.add((Term) tp[i], (Integer) tp[i + 1]);
    if (slop > 0) q.setSlop(slop);
    if (boost != 1f) q.setBoost(boost);
    return q;
  }

  /** runs of consecutive positions found in the first documents of a field (deterministic: terms in order) */
  static List<List<Term>> runs(IndexReader r, String field) throws Exception {
    java.util.TreeMap<Integer, java.util.TreeMap<Integer, Term>> byDoc = new java.util.TreeMap<>();
    Terms terms = MultiFields.getTerms(r, field);
    List<List<Term>> res = new ArrayList<>();
    if (terms == null || !terms.hasPositions()) return res;
    TermsEnum te = terms.iterator();
    BytesRef b;
    int n = 0;
    while ((b = te.next()) != null && n++ < 20000) {
      PostingsEnum pe = MultiFields.getTermPositionsEnum(r, null, field, b, PostingsEnum.POSITIONS);
      if (pe == null) continue;
      Term t = new Term(field, BytesRef.deepCopyOf(b));
      int d;
      while ((d = pe.nextDoc()) != DocIdSetIterator.NO_MORE_DOCS && d < 40) {
        int f = pe.freq();
        for (int i = 0; i < f; i++) {
          int pos = pe.nextPosition();
          byDoc.computeIfAbsent(d, k -> new java.util.TreeMap<>()).putIfAbsent(pos, t);
        }
      }
    }
    for (java.util.Map.Entry<Integer, java.util.TreeMap<Integer, Term>> e : byDoc.entrySet()) {
      List<Term> run = new ArrayList<>();
      int prev = -2;
      for (java.util.Map.Entry<Integer, Term> pe2 : e.getValue().entrySet()) {
        if (pe2.getKey() != prev + 1) {
          if (run.size() >= 3) break;
          run = new ArrayList<>();
        }
        run.add(pe2.getValue());
        prev = pe2.getKey();
      }
      if (run.size() >= 3) {
        res.add(run);
        if (res.size() >= 2) break;
      }
    }
    return res;
  }

  static String phraseDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      java.util.Map<String, Query> qs = new java.util.LinkedHashMap<>();
      int nf = 0;
      for (String f : MultiFields.getFields(r)) {
        Terms ft = MultiFields.getTerms(r, f);
        List<Term> pt = pickTerms(r, f);
        if (ft != null && !ft.hasPositions() && pt.size() >= 2) {
          qs.put("nopos " + f, pq(0, 1f, pt.get(0), 0, pt.get(1), 1));
        }
        if (nf >= 2) continue;
        List<List<Term>> rs = runs(r, f);
        if (rs.isEmpty()) continue;
        nf++;
        qs.put("missing " + f, pq(0, 1f, new Term(f, "zzzzzzzz"), 0, new Term(f, "zzzzzzzy"), 1));
        qs.put("single " + f, pq(0, 1f, pt.get(0), 0));
        for (int ri = 0; ri < rs.size(); ri++) {
          List<Term> ru = rs.get(ri);
          String k = f + "#" + ri + " ";
          Term a = ru.get(0), bb = ru.get(1), c = ru.get(2);
          Term d = ru.size() > 3 ? ru.get(3) : ru.get(0);
          qs.put(k + "p2", pq(0, 1f, a, 0, bb, 1));
          qs.put(k + "p3", pq(0, 1f, a, 0, bb, 1, c, 2));
          qs.put(k + "p4", pq(0, 1f, a, 0, bb, 1, c, 2, d, 3));
          qs.put(k + "p2^2.5", pq(0, 2.5f, a, 0, bb, 1));
          qs.put(k + "p2rev", pq(0, 1f, bb, 0, a, 1));
          qs.put(k + "p2rev~2", pq(2, 1f, bb, 0, a, 1));
          qs.put(k + "p2rev~5", pq(5, 1f, bb, 0, a, 1));
          qs.put(k + "p2~1", pq(1, 1f, a, 0, bb, 1));
          qs.put(k + "p3~1", pq(1, 1f, a, 0, bb, 1, c, 2));
          qs.put(k + "p3shuf~4", pq(4, 1f, c, 0, a, 1, bb, 2));
          qs.put(k + "p4~3", pq(3, 1f, a, 0, bb, 1, c, 2, d, 3));
          qs.put(k + "p4rev~10", pq(10, 1f, d, 0, c, 1, bb, 2, a, 3));
          qs.put(k + "gap", pq(0, 1f, a, 0, c, 2));
          qs.put(k + "gap~1", pq(1, 1f, a, 0, c, 3));
          qs.put(k + "start3", pq(0, 1f, a, 3, bb, 4));
          qs.put(k + "rpt", pq(0, 1f, a, 0, bb, 1, a, 2));
          qs.put(k + "rpt~3", pq(3, 1f, a, 0, bb, 1, a, 2));
          qs.put(k + "rpt2~2", pq(2, 1f, a, 0, a, 1));
          qs.put(k + "rpt2", pq(0, 1f, a, 0, a, 1));
          qs.put(k + "rpt3~6", pq(6, 1f, a, 0, bb, 1, a, 2, bb, 3));
          qs.put(k + "samepos", pq(0, 1f, a, 0, bb, 0));
          qs.put(k + "samepos~1", pq(1, 1f, a, 0, bb, 0));
          qs.put(k + "bool", bq(0, false, 1f, BooleanClause.Occur.MUST, pq(0, 1f, a, 0, bb, 1), BooleanClause.Occur.SHOULD, pq(1, 1f, bb, 0, c, 1)));
        }
      }
      qs.put("empty", new PhraseQuery());
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0f, 0.3f)};
      String[] simNames = {"default", "bm25", "bm25b"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        for (java.util.Map.Entry<String, Query> e : qs.entrySet()) {
          runQuery(s, e.getKey(), e.getValue(), out);
          scan(s, e.getKey(), e.getValue(), out);
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static Term[] T(Term... t) { return t; }

  static MultiPhraseQuery mp(int slop, float boost, Object... tp) {
    MultiPhraseQuery q = new MultiPhraseQuery();
    for (int i = 0; i < tp.length; i += 2) q.add((Term[]) tp[i], (Integer) tp[i + 1]);
    if (slop > 0) q.setSlop(slop);
    if (boost != 1f) q.setBoost(boost);
    return q;
  }

  static String mphraseDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      java.util.Map<String, Query> qs = new java.util.LinkedHashMap<>();
      int nf = 0;
      for (String f : MultiFields.getFields(r)) {
        Terms ft = MultiFields.getTerms(r, f);
        List<Term> pt = pickTerms(r, f);
        if (ft != null && !ft.hasPositions() && pt.size() >= 2) {
          qs.put("nopos " + f, mp(0, 1f, T(pt.get(0)), 0, T(pt.get(1)), 1));
        }
        if (nf >= 2) continue;
        List<List<Term>> rs = runs(r, f);
        if (rs.isEmpty()) continue;
        nf++;
        Term z = new Term(f, "zzzzzzzz");
        qs.put("missing " + f, mp(0, 1f, T(z), 0, T(new Term(f, "zzzzzzzy")), 1));
        qs.put("single " + f, mp(0, 1f, T(pt.get(0)), 0));
        qs.put("single2 " + f, mp(0, 1f, T(pt.get(0), pt.get(pt.size() - 1)), 0));
        for (int ri = 0; ri < rs.size(); ri++) {
          List<Term> ru = rs.get(ri);
          String k = f + "#" + ri + " ";
          Term a = ru.get(0), bb = ru.get(1), c = ru.get(2);
          Term d = ru.size() > 3 ? ru.get(3) : ru.get(0);
          for (int sl : new int[] {0, 1, 2, 5}) {
            String K = k + "~" + sl + " ";
            qs.put(K + "plain2", mp(sl, 1f, T(a), 0, T(bb), 1));
            qs.put(K + "plain3", mp(sl, 1f, T(a), 0, T(bb), 1, T(c), 2));
            qs.put(K + "u1", mp(sl, 1f, T(a, c), 0, T(bb), 1));
            qs.put(K + "u2", mp(sl, 1f, T(a), 0, T(bb, c), 1));
            qs.put(K + "u12", mp(sl, 1f, T(a, d), 0, T(bb, c), 1));
            qs.put(K + "u123", mp(sl, 1f, T(a, d), 0, T(bb, c), 1, T(c, a, bb), 2));
            qs.put(K + "miss1", mp(sl, 1f, T(a, z), 0, T(bb), 1));
            qs.put(K + "miss2", mp(sl, 1f, T(z), 0, T(bb), 1));
            qs.put(K + "rep", mp(sl, 1f, T(a, bb), 0, T(a, bb), 1));
            qs.put(K + "rep3", mp(sl, 1f, T(a, bb), 0, T(a, bb), 1, T(a, bb), 2));
            qs.put(K + "gap", mp(sl, 1f, T(a), 0, T(c, d), 2));
            qs.put(K + "gap2", mp(sl, 1f, T(a, bb), 1, T(c, d), 4));
            qs.put(K + "samepos", mp(sl, 1f, T(a), 0, T(bb, c), 0));
            qs.put(K + "rev", mp(sl, 1f, T(bb, c), 0, T(a, d), 1));
            qs.put(K + "dup", mp(sl, 1f, T(a, a), 0, T(bb, bb), 1));
          }
          qs.put(k + "u12^2.5", mp(0, 2.5f, T(a, d), 0, T(bb, c), 1));
          qs.put(k + "u12~3^2.5", mp(3, 2.5f, T(a, d), 0, T(bb, c), 1));
          qs.put(k + "bool", bq(0, false, 1f, BooleanClause.Occur.MUST, mp(0, 1f, T(a, c), 0, T(bb, d), 1), BooleanClause.Occur.SHOULD, mp(1, 1f, T(bb), 0, T(c, a), 1)));
        }
      }
      qs.put("empty", new MultiPhraseQuery());
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0f, 0.3f)};
      String[] simNames = {"default", "bm25", "bm25b"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        for (java.util.Map.Entry<String, Query> e : qs.entrySet()) {
          runQuery(s, e.getKey(), e.getValue(), out);
          scan(s, e.getKey(), e.getValue(), out);
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static BytesRef upTo(BytesRef b) {
    byte[] x = new byte[b.length + 1];
    System.arraycopy(b.bytes, b.offset, x, 0, b.length);
    x[b.length] = (byte) 0xff;
    return new BytesRef(x);
  }

  static SpanTermQuery st(Term t) { return new SpanTermQuery(t); }

  static SpanQuery sb(SpanQuery q, float boost) { q.setBoost(boost); return q; }

  static SpanNearQuery near(int slop, boolean ordered, SpanQuery... c) { return new SpanNearQuery(c, slop, ordered); }

  static <Q extends MultiTermQuery> Q mtqp(Q q, MultiTermQuery.RewriteMethod rm) { q.setRewriteMethod(rm); return q; }

  static class PhraseQueryHelper {
    Query make(Term a, Term b) { PhraseQuery q = new PhraseQuery(); q.add(a); q.add(b); return q; }
  }

  static String spansDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      java.util.Map<String, Query> qs = new java.util.LinkedHashMap<>();
      int nf = 0;
      for (String f : MultiFields.getFields(r)) {
        Terms ft = MultiFields.getTerms(r, f);
        List<Term> pt = pickTerms(r, f);
        if (ft != null && !ft.hasPositions() && pt.size() >= 2) {
          qs.put("nopos " + f, new SpanNearQuery(new SpanQuery[] {st(pt.get(0)), st(pt.get(1))}, 0, true));
        }
        if (nf >= 2) continue;
        List<List<Term>> rs = runs(r, f);
        if (rs.isEmpty()) continue;
        nf++;
        Term z = new Term(f, "zzzzzzzz");
        qs.put("missing " + f, st(z));
        qs.put("single " + f, st(pt.get(0)));
        for (int ri = 0; ri < rs.size(); ri++) {
          List<Term> ru = rs.get(ri);
          String k = f + "#" + ri + " ";
          Term a = ru.get(0), bb = ru.get(1), c = ru.get(2);
          Term d = ru.size() > 3 ? ru.get(3) : ru.get(0);
          SpanQuery A = st(a), B = st(bb), C = st(c), D = st(d), Z = st(z);
          qs.put(k + "term", A);
          qs.put(k + "term^3", sb(st(a), 3f));
          for (int sl : new int[] {0, 1, 3, 10}) {
            for (boolean ord : new boolean[] {true, false}) {
              String K = k + "near" + sl + (ord ? "o " : "u ");
              qs.put(K + "ab", near(sl, ord, st(a), st(bb)));
              qs.put(K + "ba", near(sl, ord, st(bb), st(a)));
              qs.put(K + "abc", near(sl, ord, st(a), st(bb), st(c)));
              qs.put(K + "cab", near(sl, ord, st(c), st(a), st(bb)));
              qs.put(K + "aa", near(sl, ord, st(a), st(a)));
              qs.put(K + "abcd", near(sl, ord, st(a), st(bb), st(c), st(d)));
              qs.put(K + "az", near(sl, ord, st(a), st(z)));
              qs.put(K + "orab_c", near(sl, ord, new SpanOrQuery(st(a), st(bb)), st(c)));
              qs.put(K + "nest", near(sl, ord, near(sl, ord, st(a), st(bb)), st(c)));
              qs.put(K + "nest2", near(sl, ord, st(a), near(sl, !ord, st(bb), st(c))));
              qs.put(K + "^2", sb(near(sl, ord, st(a), st(bb)), 2f));
            }
          }
          qs.put(k + "or ab", new SpanOrQuery(st(a), st(bb)));
          qs.put(k + "or abcd", new SpanOrQuery(st(a), st(bb), st(c), st(d)));
          qs.put(k + "or az", new SpanOrQuery(st(a), st(z)));
          qs.put(k + "or zz", new SpanOrQuery(st(z), st(z)));
          qs.put(k + "or aa", new SpanOrQuery(st(a), st(a)));
          qs.put(k + "or nest", new SpanOrQuery(near(1, true, st(a), st(bb)), st(c)));
          qs.put(k + "or near2", new SpanOrQuery(near(2, true, st(a), st(bb)), near(2, false, st(bb), st(c))));
          qs.put(k + "or empty", new SpanOrQuery());
          qs.put(k + "not ab_c", new SpanNotQuery(near(3, true, st(a), st(bb)), st(c)));
          qs.put(k + "not a_a", new SpanNotQuery(st(a), st(a)));
          qs.put(k + "not a_z", new SpanNotQuery(st(a), st(z)));
          qs.put(k + "not or_b", new SpanNotQuery(new SpanOrQuery(st(a), st(bb), st(c)), st(bb)));
          qs.put(k + "not near_or d1", new SpanNotQuery(near(5, false, st(a), st(c)), new SpanOrQuery(st(bb), st(d)), 1));
          qs.put(k + "not near_or p2q3", new SpanNotQuery(near(5, false, st(a), st(c)), new SpanOrQuery(st(bb), st(d)), 2, 3));
          qs.put(k + "not orr_near", new SpanNotQuery(new SpanOrQuery(st(a), st(c)), near(2, true, st(a), st(bb)), 0, 1));
          qs.put(k + "not neg", new SpanNotQuery(new SpanOrQuery(st(a), st(c)), st(bb), -4, -2));
          for (int e : new int[] {1, 2, 5, 30}) {
            qs.put(k + "first a" + e, new SpanFirstQuery(st(a), e));
            qs.put(k + "first near" + e, new SpanFirstQuery(near(2, true, st(a), st(bb)), e));
            qs.put(k + "first or" + e, new SpanFirstQuery(new SpanOrQuery(st(a), st(bb), st(c)), e));
          }
          qs.put(k + "range or 2-20", new SpanPositionRangeQuery(new SpanOrQuery(st(a), st(bb), st(c)), 2, 20));
          qs.put(k + "range a 0-3", new SpanPositionRangeQuery(st(a), 0, 3));
          qs.put(k + "range near 5-9", new SpanPositionRangeQuery(near(3, false, st(a), st(bb)), 5, 9));
          qs.put(k + "containing", new SpanContainingQuery(near(5, false, st(a), st(c)), st(bb)));
          qs.put(k + "containing or", new SpanContainingQuery(near(8, true, st(a), st(c)), new SpanOrQuery(st(bb), st(d))));
          qs.put(k + "containing same", new SpanContainingQuery(near(3, false, st(a), st(bb)), st(a)));
          qs.put(k + "within", new SpanWithinQuery(near(5, false, st(a), st(c)), st(bb)));
          qs.put(k + "within or", new SpanWithinQuery(near(8, true, st(a), st(c)), new SpanOrQuery(st(bb), st(d))));
          qs.put(k + "within same", new SpanWithinQuery(near(3, false, st(a), st(bb)), st(a)));
          qs.put(k + "containing^2", sb(new SpanContainingQuery(near(5, false, st(a), st(c)), st(bb)), 2f));
          qs.put(k + "mask a", new FieldMaskingSpanQuery(st(a), "other"));
          qs.put(k + "mask a as f", new FieldMaskingSpanQuery(st(a), f));
          qs.put(k + "near mask", near(2, false, st(a), new FieldMaskingSpanQuery(st(bb), f)));
          String ptext = cleanText(a.bytes());
          if (ptext != null && ptext.length() > 0) {
            int pn = Math.max(1, ptext.codePointCount(0, ptext.length()) - 1);
            String pre = cpPrefix(ptext, pn);
            String wc = cpPrefix(ptext, pn) + "*";
            qs.put(k + "mtq prefix", new SpanMultiTermQueryWrapper<PrefixQuery>(new PrefixQuery(new Term(f, pre))));
            qs.put(k + "mtq wildcard", new SpanMultiTermQueryWrapper<WildcardQuery>(new WildcardQuery(new Term(f, wc))));
            qs.put(k + "mtq prefix top3", new SpanMultiTermQueryWrapper<PrefixQuery>(mtqp(new PrefixQuery(new Term(f, pre)), new MultiTermQuery.TopTermsScoringBooleanQueryRewrite(3))));
            qs.put(k + "mtq range", new SpanMultiTermQueryWrapper<TermRangeQuery>(new TermRangeQuery(f, a.bytes(), upTo(a.bytes()), true, true)));
            qs.put(k + "mtq near", near(3, false, new SpanMultiTermQueryWrapper<PrefixQuery>(new PrefixQuery(new Term(f, pre))), st(bb)));
            qs.put(k + "mtq fuzzy", new SpanMultiTermQueryWrapper<FuzzyQuery>(new FuzzyQuery(a, 1, 0, 50, true)));
            qs.put(k + "mtq^2", sb(new SpanMultiTermQueryWrapper<PrefixQuery>(new PrefixQuery(new Term(f, pre))), 2f));
          }
          qs.put(k + "paycheck a", new SpanPayloadCheckQuery(st(a), java.util.Arrays.asList(new byte[] {1})));
          qs.put(k + "paycheck empty", new SpanPayloadCheckQuery(st(a), new ArrayList<byte[]>()));
          qs.put(k + "paycheck or", new SpanPayloadCheckQuery(new SpanOrQuery(st(a), st(bb)), java.util.Arrays.asList(new byte[] {1, 2})));
          try {
            qs.put(k + "paycheck near ctor", new SpanPayloadCheckQuery(near(1, true, st(a), st(bb)), new ArrayList<byte[]>()));
          } catch (IllegalArgumentException e) {
            qs.put(k + "paycheck near ctor threw", new SpanOrQuery());
          }
          qs.put(k + "nearpay", new SpanNearPayloadCheckQuery(near(2, true, st(a), st(bb)), java.util.Arrays.asList(new byte[] {1})));
          qs.put(k + "nearpay empty", new SpanNearPayloadCheckQuery(near(2, true, st(a), st(bb)), new ArrayList<byte[]>()));
          qs.put(k + "bool", bq(0, false, 1f, BooleanClause.Occur.MUST, near(3, false, st(a), st(bb)), BooleanClause.Occur.SHOULD, new SpanFirstQuery(st(c), 10), BooleanClause.Occur.MUST_NOT, new TermQuery(d)));
          qs.put(k + "bool2", bq(0, false, 1f, BooleanClause.Occur.SHOULD, new SpanOrQuery(st(a), st(bb)), BooleanClause.Occur.SHOULD, new PhraseQueryHelper().make(a, bb)));
        }
      }
      qs.put("empty", new SpanOrQuery());
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0f, 0.3f)};
      String[] simNames = {"default", "bm25", "bm25b"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        for (java.util.Map.Entry<String, Query> e : qs.entrySet()) {
          runQuery(s, e.getKey(), e.getValue(), out);
          scan(s, e.getKey(), e.getValue(), out);
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static DisjunctionMaxQuery dm(float tb, Query... qs) {
    DisjunctionMaxQuery q = new DisjunctionMaxQuery(tb);
    for (Query x : qs) q.add(x);
    return q;
  }

  static Query sbq(Query q, float boost) { q.setBoost(boost); return q; }

  static String dismaxDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      java.util.Map<String, Query> qs = new java.util.LinkedHashMap<>();
      int nf = 0;
      for (String f : MultiFields.getFields(r)) {
        Terms ft = MultiFields.getTerms(r, f);
        List<Term> pt = pickTerms(r, f);
        if (ft != null && !ft.hasPositions() && pt.size() >= 2) {
          qs.put("nopos " + f, dm(0f, new TermQuery(pt.get(0)), new TermQuery(pt.get(1))));
        }
        if (nf >= 2) continue;
        List<List<Term>> rs = runs(r, f);
        if (rs.isEmpty()) continue;
        nf++;
        Term z = new Term(f, "zzzzzzzz");
        qs.put("missing " + f, dm(0f, new TermQuery(z), new TermQuery(new Term(f, "zzzzzzzy"))));
        qs.put("single " + f, dm(0.5f, new TermQuery(pt.get(0))));
        for (int ri = 0; ri < rs.size(); ri++) {
          List<Term> ru = rs.get(ri);
          String k = f + "#" + ri + " ";
          Term a = ru.get(0), bb = ru.get(1), c = ru.get(2);
          Term d = ru.size() > 3 ? ru.get(3) : ru.get(0);
          TermQuery A = new TermQuery(a), B = new TermQuery(bb), C = new TermQuery(c), D = new TermQuery(d), Z = new TermQuery(z);
          for (float tb : new float[] {0f, 0.1f, 0.3f, 1f}) {
            String K = k + "tb" + tb + " ";
            qs.put(K + "ab", dm(tb, new TermQuery(a), new TermQuery(bb)));
            qs.put(K + "abcd", dm(tb, new TermQuery(a), new TermQuery(bb), new TermQuery(c), new TermQuery(d)));
            qs.put(K + "aa", dm(tb, new TermQuery(a), new TermQuery(a)));
            qs.put(K + "az", dm(tb, new TermQuery(a), new TermQuery(z)));
            qs.put(K + "zz", dm(tb, new TermQuery(z), new TermQuery(z)));
            qs.put(K + "a", dm(tb, new TermQuery(a)));
            qs.put(K + "a^3", sbq(dm(tb, new TermQuery(a)), 3f));
            qs.put(K + "ab^2", sbq(dm(tb, new TermQuery(a), new TermQuery(bb)), 2f));
            qs.put(K + "boosted subs", dm(tb, sbq(new TermQuery(a), 2f), sbq(new TermQuery(bb), 0.5f), new TermQuery(c)));
            qs.put(K + "phrase", dm(tb, pq(0, 1f, a, 0, bb, 1), new TermQuery(c)));
            qs.put(K + "phrase2", dm(tb, pq(2, 1f, bb, 0, a, 1), pq(0, 1f, c, 0, d, 1), new TermQuery(a)));
            qs.put(K + "bool", dm(tb, bq(0, false, 1f, BooleanClause.Occur.MUST, new TermQuery(a), BooleanClause.Occur.SHOULD, new TermQuery(bb)), new TermQuery(c)));
            qs.put(K + "nest", dm(tb, dm(0.2f, new TermQuery(a), new TermQuery(bb)), dm(0.7f, new TermQuery(c), new TermQuery(d))));
            qs.put(K + "span", dm(tb, new SpanNearQuery(new SpanQuery[] {st(a), st(bb)}, 3, false), st(c)));
            qs.put(K + "prefix", dm(tb, new PrefixQuery(new Term(f, cpPrefix(cleanText(a.bytes()) == null ? "a" : cleanText(a.bytes()), 1))), new TermQuery(bb)));
            qs.put(K + "none", dm(tb, new MatchNoDocsQuery(), new TermQuery(a)));
            qs.put(K + "all", dm(tb, new MatchAllDocsQuery(), new TermQuery(a)));
          }
          qs.put(k + "none", new MatchNoDocsQuery());
          qs.put(k + "none^2", sbq(new MatchNoDocsQuery(), 2f));
          qs.put(k + "bool none", bq(0, false, 1f, BooleanClause.Occur.SHOULD, new MatchNoDocsQuery(), BooleanClause.Occur.SHOULD, new TermQuery(a)));
          qs.put(k + "bool must none", bq(0, false, 1f, BooleanClause.Occur.MUST, new MatchNoDocsQuery(), BooleanClause.Occur.SHOULD, new TermQuery(a)));
          qs.put(k + "bool dm", bq(0, false, 1f, BooleanClause.Occur.MUST, dm(0.3f, new TermQuery(a), new TermQuery(bb)), BooleanClause.Occur.SHOULD, dm(0f, new TermQuery(c), new TermQuery(d)), BooleanClause.Occur.MUST_NOT, new TermQuery(z)));
          qs.put(k + "bool dm2", bq(0, false, 1f, BooleanClause.Occur.SHOULD, dm(0.3f, new TermQuery(a), new TermQuery(bb)), BooleanClause.Occur.SHOULD, dm(0.3f, new TermQuery(a), new TermQuery(bb))));
        }
      }
      qs.put("empty", new DisjunctionMaxQuery(0.5f));
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity(), new BM25Similarity(2.0f, 0.3f)};
      String[] simNames = {"default", "bm25", "bm25b"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        for (java.util.Map.Entry<String, Query> e : qs.entrySet()) {
          runQuery(s, e.getKey(), e.getValue(), out);
          scan(s, e.getKey(), e.getValue(), out);
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  interface QSup { Query get() throws Exception; }

  /** the term text when the bytes are strict UTF-8, else null */
  static String cleanText(BytesRef b) {
    try {
      return java.nio.charset.StandardCharsets.UTF_8.newDecoder()
          .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
          .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
          .decode(java.nio.ByteBuffer.wrap(b.bytes, b.offset, b.length)).toString();
    } catch (java.nio.charset.CharacterCodingException e) {
      return null;
    }
  }

  static String cpPrefix(String s, int n) {
    int cps = s.codePointCount(0, s.length());
    return s.substring(0, s.offsetByCodePoints(0, Math.min(n, cps)));
  }

  static String cpSuffix(String s, int n) {
    int cps = s.codePointCount(0, s.length());
    return s.substring(s.offsetByCodePoints(0, cps - Math.min(n, cps)));
  }

  static String rep(String x, int n) { StringBuilder b = new StringBuilder(); for (int i = 0; i < n; i++) b.append(x); return b.toString(); }

  static int cpLen(String s) { return s.codePointCount(0, s.length()); }

  /** first two code points swapped (a typo) */
  static String swap2(String s) {
    int[] cp = s.codePoints().toArray();
    if (cp.length >= 2) { int t = cp[0]; cp[0] = cp[1]; cp[1] = t; }
    return new String(cp, 0, cp.length);
  }

  static MultiTermQuery mtq(MultiTermQuery q, MultiTermQuery.RewriteMethod rm, float boost) {
    if (rm != null) q.setRewriteMethod(rm);
    if (boost != 1f) q.setBoost(boost);
    return q;
  }

  static void putQ(java.util.Map<String, Query> qs, java.util.Map<String, String> out, String key, QSup sup) {
    try { qs.put(key, sup.get()); } catch (Throwable t) { out.put(key + " ctor", "EX:" + ex(t)); }
  }

  static String multiDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      List<String> fields = new ArrayList<>();
      for (String f : MultiFields.getFields(r)) if (fields.size() < 2) fields.add(f);
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity()};
      String[] simNames = {"default", "bm25"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        for (int fi = 0; fi < fields.size(); fi++) {
          final String f = fields.get(fi);
          final String P = "f" + fi + ":";
          List<BytesRef> bs = new ArrayList<>();
          List<String> ss = new ArrayList<>();
          Terms terms = MultiFields.getTerms(r, f);
          if (terms != null) {
            TermsEnum te = terms.iterator();
            BytesRef b;
            int seen = 0;
            while ((b = te.next()) != null && seen++ < 5000) {
              String txt = cleanText(b);
              if (txt != null) { bs.add(BytesRef.deepCopyOf(b)); ss.add(txt); }
            }
          }
          int n = ss.size();
          if (n < 3) continue;
          int[] ix = {0, n / 4, n / 2, (3 * n) / 4, n - 1};
          final BytesRef b0 = bs.get(ix[0]), b1 = bs.get(ix[1]), bm = bs.get(ix[2]), b3 = bs.get(ix[3]), bl = bs.get(ix[4]);
          final String s0 = ss.get(ix[0]), s1 = ss.get(ix[1]), sm = ss.get(ix[2]), s3 = ss.get(ix[3]), sl = ss.get(ix[4]);
          MultiTermQuery.RewriteMethod SB = MultiTermQuery.SCORING_BOOLEAN_REWRITE, CB = MultiTermQuery.CONSTANT_SCORE_BOOLEAN_REWRITE;
          MultiTermQuery.RewriteMethod TT = new MultiTermQuery.TopTermsScoringBooleanQueryRewrite(4);
          MultiTermQuery.RewriteMethod TO = new MultiTermQuery.TopTermsBoostOnlyBooleanQueryRewrite(3);
          MultiTermQuery.RewriteMethod BL = new MultiTermQuery.TopTermsBlendedFreqScoringRewrite(5);
          java.util.Map<String, Query> qs = new java.util.LinkedHashMap<>();
          putQ(qs, out, P + "r01", () -> mtq(new TermRangeQuery(f, b0, bm, true, true), null, 1f));
          putQ(qs, out, P + "r02", () -> mtq(new TermRangeQuery(f, b1, b3, false, false), null, 1f));
          putQ(qs, out, P + "r03", () -> mtq(new TermRangeQuery(f, bm, null, true, true), null, 1f));
          putQ(qs, out, P + "r04", () -> mtq(new TermRangeQuery(f, null, b1, true, true), null, 1f));
          putQ(qs, out, P + "r05", () -> mtq(new TermRangeQuery(f, b0, bl, true, false), SB, 1f));
          putQ(qs, out, P + "r06", () -> mtq(new TermRangeQuery(f, b1, b3, true, true), CB, 1f));
          putQ(qs, out, P + "r07", () -> mtq(new TermRangeQuery(f, bm, bm, true, true), null, 1f));
          putQ(qs, out, P + "r08", () -> mtq(new TermRangeQuery(f, b0, b3, true, true), null, 2.5f));
          putQ(qs, out, P + "r09", () -> mtq(new TermRangeQuery(f, b0, bl, true, true), TT, 1f));
          putQ(qs, out, P + "r10", () -> mtq(new TermRangeQuery(f, b0, bl, true, true), TO, 1f));
          putQ(qs, out, P + "r11", () -> mtq(new TermRangeQuery(f, b3, b1, true, true), null, 1f));
          putQ(qs, out, P + "r12", () -> mtq(new TermRangeQuery(f, null, null, true, true), null, 1f));
          putQ(qs, out, P + "p01", () -> mtq(new PrefixQuery(new Term(f, cpPrefix(sm, 1))), null, 1f));
          putQ(qs, out, P + "p02", () -> mtq(new PrefixQuery(new Term(f, cpPrefix(s1, 2))), null, 1f));
          putQ(qs, out, P + "p03", () -> mtq(new PrefixQuery(new Term(f, cpPrefix(s3, 3))), SB, 1f));
          putQ(qs, out, P + "p04", () -> mtq(new PrefixQuery(new Term(f, s0)), null, 1f));
          putQ(qs, out, P + "p05", () -> mtq(new PrefixQuery(new Term(f, "zzzzzzzz")), null, 1f));
          putQ(qs, out, P + "p06", () -> mtq(new PrefixQuery(new Term(f, "")), null, 1f));
          putQ(qs, out, P + "p07", () -> mtq(new PrefixQuery(new Term(f, cpPrefix(sl, 2))), CB, 1f));
          putQ(qs, out, P + "p08", () -> mtq(new PrefixQuery(new Term(f, cpPrefix(sm, 1))), BL, 1f));
          putQ(qs, out, P + "p09", () -> mtq(new PrefixQuery(new Term(f, cpPrefix(s1, 1))), null, 3f));
          putQ(qs, out, P + "w01", () -> mtq(new WildcardQuery(new Term(f, cpPrefix(s1, 2) + "*")), null, 1f));
          putQ(qs, out, P + "w02", () -> mtq(new WildcardQuery(new Term(f, "*" + cpSuffix(sm, 2))), null, 1f));
          putQ(qs, out, P + "w03", () -> mtq(new WildcardQuery(new Term(f, cpPrefix(s3, 1) + rep("?", Math.max(0, cpLen(s3) - 1)))), null, 1f));
          putQ(qs, out, P + "w04", () -> mtq(new WildcardQuery(new Term(f, "*" + cpSuffix(cpPrefix(sl, 3), 2) + "*")), null, 1f));
          putQ(qs, out, P + "w05", () -> mtq(new WildcardQuery(new Term(f, "?" + cpSuffix(s0, Math.max(0, cpLen(s0) - 1)))), null, 1f));
          putQ(qs, out, P + "w06", () -> mtq(new WildcardQuery(new Term(f, "*")), null, 1f));
          putQ(qs, out, P + "w07", () -> mtq(new WildcardQuery(new Term(f, "\\*")), null, 1f));
          putQ(qs, out, P + "w08", () -> mtq(new WildcardQuery(new Term(f, cpPrefix(sm, 1) + "*" + cpSuffix(sm, 1))), SB, 1f));
          putQ(qs, out, P + "w09", () -> mtq(new WildcardQuery(new Term(f, cpPrefix(s1, 1) + "*")), CB, 1f));
          putQ(qs, out, P + "w10", () -> mtq(new WildcardQuery(new Term(f, sm)), null, 1f));
          putQ(qs, out, P + "x01", () -> mtq(new RegexpQuery(new Term(f, cpPrefix(sm, 1) + ".*")), null, 1f));
          putQ(qs, out, P + "x02", () -> mtq(new RegexpQuery(new Term(f, "(" + cpPrefix(s0, 1) + "|" + cpPrefix(sl, 1) + ").*")), null, 1f));
          putQ(qs, out, P + "x03", () -> mtq(new RegexpQuery(new Term(f, "[a-m].*")), null, 1f));
          putQ(qs, out, P + "x04", () -> mtq(new RegexpQuery(new Term(f, ".*" + cpSuffix(s1, 1) + "?")), null, 1f));
          putQ(qs, out, P + "x05", () -> mtq(new RegexpQuery(new Term(f, cpPrefix(s3, 1) + "[a-z]{2,4}")), null, 1f));
          putQ(qs, out, P + "x06", () -> mtq(new RegexpQuery(new Term(f, "~(" + cpPrefix(sm, 2) + ".*)")), null, 1f));
          putQ(qs, out, P + "x07", () -> mtq(new RegexpQuery(new Term(f, cpPrefix(s1, 1) + "[a-z]+")), SB, 1f));
          putQ(qs, out, P + "x08", () -> mtq(new RegexpQuery(new Term(f, "(")), null, 1f));
          putQ(qs, out, P + "x09", () -> mtq(new RegexpQuery(new Term(f, "[a-z0-9]+(a|e)")), CB, 1f));
          putQ(qs, out, P + "x10", () -> mtq(new RegexpQuery(new Term(f, "<1-30>")), null, 1f));
          putQ(qs, out, P + "x11", () -> mtq(new RegexpQuery(new Term(f, ".*[0-9].*&.*[a-z].*")), null, 1f));
          putQ(qs, out, P + "x12", () -> mtq(new RegexpQuery(new Term(f, "")), null, 1f));
          putQ(qs, out, P + "z01", () -> mtq(new FuzzyQuery(new Term(f, sm), 1), null, 1f));
          putQ(qs, out, P + "z02", () -> mtq(new FuzzyQuery(new Term(f, sm), 2), null, 1f));
          putQ(qs, out, P + "z03", () -> mtq(new FuzzyQuery(new Term(f, s1), 2, 1), null, 1f));
          putQ(qs, out, P + "z04", () -> mtq(new FuzzyQuery(new Term(f, s3), 1, 2, 50, false), null, 1f));
          putQ(qs, out, P + "z05", () -> mtq(new FuzzyQuery(new Term(f, sm), 0), null, 1f));
          putQ(qs, out, P + "z06", () -> mtq(new FuzzyQuery(new Term(f, swap2(sm)), 1), null, 1f));
          putQ(qs, out, P + "z07", () -> mtq(new FuzzyQuery(new Term(f, swap2(sm)), 1, 0, 50, false), null, 1f));
          putQ(qs, out, P + "z08", () -> mtq(new FuzzyQuery(new Term(f, cpPrefix(sm, Math.max(1, cpLen(sm) - 1))), 2), null, 1f));
          putQ(qs, out, P + "z09", () -> mtq(new FuzzyQuery(new Term(f, sm), 1), SB, 1f));
          putQ(qs, out, P + "z10", () -> mtq(new FuzzyQuery(new Term(f, sm), 2, 0, 3, true), null, 1f));
          putQ(qs, out, P + "z11", () -> mtq(new FuzzyQuery(new Term(f, sm), 2), CB, 1f));
          putQ(qs, out, P + "z12", () -> mtq(new FuzzyQuery(new Term(f, sl), 2, 0, 1, true), null, 1f));
          putQ(qs, out, P + "z13", () -> mtq(new FuzzyQuery(new Term(f, "zzzzzzzzz"), 2), null, 1f));
          putQ(qs, out, P + "z14", () -> mtq(new FuzzyQuery(new Term(f, sm), 2, 1000), null, 1f));
          putQ(qs, out, P + "z15", () -> mtq(new FuzzyQuery(new Term(f, s1), 1), TO, 1f));
          for (java.util.Map.Entry<String, Query> e : qs.entrySet()) {
            runQuery(s, e.getKey(), e.getValue(), out);
            if (si == 0) scan(s, e.getKey(), e.getValue(), out);
          }
          if (si == 0) {
            // the automata themselves (state numbering depends on determinize / minimize)
            String[] res = {cpPrefix(sm, 1) + ".*", "(" + cpPrefix(s0, 1) + "|" + cpPrefix(sl, 1) + ").*", "[a-m].*", ".*" + cpSuffix(s1, 1) + "?", cpPrefix(s3, 1) + "[a-z]{2,4}", "~(" + cpPrefix(sm, 2) + ".*)", "[a-z0-9]+(a|e)", "<1-30>", ".*[0-9].*&.*[a-z].*", "(ab|cd)*e+", "a{3,}", "[^a-c]x?"};
            for (int i = 0; i < res.length; i++) {
              final String re = res[i];
              out.put(P + "auto-re" + i, tryOp(() -> new RegExp(re).toAutomaton().toDot()));
            }
            for (String w : new String[] {sm, s1, s3}) {
              for (int d = 0; d <= 2; d++) {
                for (boolean tr : new boolean[] {true, false}) {
                  final int dd = d;
                  final String ww = w;
                  out.put(P + "auto-lev" + cpLen(w) + "-" + d + (tr ? "t" : "n") + "-" + Integer.toHexString(w.hashCode()), tryOp(() -> {
                    Automaton a = new LevenshteinAutomata(ww, tr).toAutomaton(dd, dd == 1 ? "p" : "");
                    return a == null ? "null" : a.toDot();
                  }));
                }
              }
            }
          }
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static void numQs(java.util.Map<String, Query> qs, java.util.Map<String, String> out, String P, String f, boolean isLong, long[] v) {
    MultiTermQuery.RewriteMethod SB = MultiTermQuery.SCORING_BOOLEAN_REWRITE, CB = MultiTermQuery.CONSTANT_SCORE_BOOLEAN_REWRITE;
    MultiTermQuery.RewriteMethod TT = new MultiTermQuery.TopTermsScoringBooleanQueryRewrite(3);
    // kind 0 = integral (long/int), kind 1 = floating (double/float)
    for (int kind = 0; kind < 2; kind++) {
      final int k = kind;
      String K = P + (isLong ? (k == 0 ? "L" : "D") : (k == 0 ? "I" : "F"));
      Object[] o = new Object[5];
      boolean ok = true;
      for (int i = 0; i < 5; i++) {
        if (isLong) {
          if (k == 0) o[i] = Long.valueOf(v[i]);
          else { double d = NumericUtils.sortableLongToDouble(v[i]); if (Double.isNaN(d) || Double.isInfinite(d)) ok = false; o[i] = Double.valueOf(d); }
        } else {
          if (k == 0) o[i] = Integer.valueOf((int) v[i]);
          else { float d = NumericUtils.sortableIntToFloat((int) v[i]); if (Float.isNaN(d) || Float.isInfinite(d)) ok = false; o[i] = Float.valueOf(d); }
        }
      }
      if (!ok) continue;
      int[] steps = isLong ? new int[] {16, 4, 8} : new int[] {8, 4, 2};
      for (int st : steps) {
        String S = K + st + ":";
        putQ(qs, out, S + "n01", () -> num(f, isLong, k, st, o[1], o[3], true, true, null, 1f));
        putQ(qs, out, S + "n02", () -> num(f, isLong, k, st, o[1], o[3], false, false, null, 1f));
        putQ(qs, out, S + "n03", () -> num(f, isLong, k, st, o[0], null, true, true, null, 1f));
        putQ(qs, out, S + "n04", () -> num(f, isLong, k, st, null, o[3], true, true, null, 1f));
        putQ(qs, out, S + "n05", () -> num(f, isLong, k, st, o[2], o[2], true, true, null, 1f));
        putQ(qs, out, S + "n06", () -> num(f, isLong, k, st, o[2], o[2], false, false, null, 1f));
        putQ(qs, out, S + "n07", () -> num(f, isLong, k, st, o[3], o[1], true, true, null, 1f));
        putQ(qs, out, S + "n08", () -> num(f, isLong, k, st, null, null, true, true, null, 1f));
        putQ(qs, out, S + "n09", () -> num(f, isLong, k, st, o[0], o[4], true, true, null, 2f));
        putQ(qs, out, S + "n10", () -> num(f, isLong, k, st, o[1], o[3], true, true, SB, 1f));
        putQ(qs, out, S + "n11", () -> num(f, isLong, k, st, o[1], o[4], false, true, CB, 1f));
        putQ(qs, out, S + "n12", () -> num(f, isLong, k, st, o[0], o[4], true, true, TT, 1f));
      }
      putQ(qs, out, K + "dflt", () -> num(f, isLong, k, -1, o[1], o[3], true, false, null, 1f));
    }
  }

  static Query num(String f, boolean isLong, int k, int st, Object mn, Object mx, boolean i1, boolean i2, MultiTermQuery.RewriteMethod rm, float boost) {
    NumericRangeQuery<?> q;
    if (isLong && k == 0) q = st < 0 ? NumericRangeQuery.newLongRange(f, (Long) mn, (Long) mx, i1, i2) : NumericRangeQuery.newLongRange(f, st, (Long) mn, (Long) mx, i1, i2);
    else if (isLong) q = st < 0 ? NumericRangeQuery.newDoubleRange(f, (Double) mn, (Double) mx, i1, i2) : NumericRangeQuery.newDoubleRange(f, st, (Double) mn, (Double) mx, i1, i2);
    else if (k == 0) q = st < 0 ? NumericRangeQuery.newIntRange(f, (Integer) mn, (Integer) mx, i1, i2) : NumericRangeQuery.newIntRange(f, st, (Integer) mn, (Integer) mx, i1, i2);
    else q = st < 0 ? NumericRangeQuery.newFloatRange(f, (Float) mn, (Float) mx, i1, i2) : NumericRangeQuery.newFloatRange(f, st, (Float) mn, (Float) mx, i1, i2);
    return mtq(q, rm, boost);
  }

  static String numericDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity()};
      String[] simNames = {"default", "bm25"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        int fi = 0;
        for (String f : MultiFields.getFields(r)) {
          Terms terms = MultiFields.getTerms(r, f);
          if (terms == null) continue;
          TermsEnum te = terms.iterator();
          BytesRef b = te.next();
          if (b == null || b.length == 0) continue;
          int c0 = b.bytes[b.offset] & 0xff;
          boolean isLong = c0 == 0x20 && b.length == 11, isInt = c0 == 0x60 && b.length == 6;
          if (!isLong && !isInt) continue;
          List<Long> vals = new ArrayList<>();
          do {
            if ((b.bytes[b.offset] & 0xff) != c0) break;
            vals.add(isLong ? NumericUtils.prefixCodedToLong(b) : (long) NumericUtils.prefixCodedToInt(b));
          } while ((b = te.next()) != null && vals.size() < 20000);
          int n = vals.size();
          if (n < 5) continue;
          long[] v = {vals.get(0), vals.get(n / 4), vals.get(n / 2), vals.get((3 * n) / 4), vals.get(n - 1)};
          java.util.Map<String, Query> qs = new java.util.LinkedHashMap<>();
          numQs(qs, out, "f" + (fi++) + ":", f, isLong, v);
          for (java.util.Map.Entry<String, Query> e : qs.entrySet()) {
            runQuery(s, e.getKey(), e.getValue(), out);
            if (si == 0 && e.getKey().contains("n01")) scan(s, e.getKey(), e.getValue(), out);
          }
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static String fv(Object o) {
    if (o == null) return "null";
    if (o instanceof Long) return "L" + o;
    if (o instanceof Integer) return "I" + o;
    if (o instanceof Float) return "F" + bits((Float) o);
    if (o instanceof Double) return "D" + Long.toHexString(Double.doubleToLongBits((Double) o));
    if (o instanceof BytesRef) { BytesRef b = (BytesRef) o; StringBuilder sb = new StringBuilder("B"); for (int i = 0; i < b.length; i++) sb.append(String.format("%02x", b.bytes[b.offset + i] & 0xff)); return sb.toString(); }
    return o.getClass().getSimpleName() + ":" + o;
  }

  static String fhits(TopDocs td) {
    StringBuilder sb = new StringBuilder("total=" + td.totalHits + " max=" + bits(td.getMaxScore()) + " class=" + td.getClass().getSimpleName() + " hits=[");
    for (int i = 0; i < td.scoreDocs.length; i++) {
      if (i > 0) sb.append(',');
      ScoreDoc sd = td.scoreDocs[i];
      sb.append(sd.doc).append(':').append(bits(sd.score));
      if (sd instanceof FieldDoc) {
        sb.append('{');
        Object[] f = ((FieldDoc) sd).fields;
        if (f != null) for (int j = 0; j < f.length; j++) { if (j > 0) sb.append(';'); sb.append(fv(f[j])); }
        sb.append('}');
      }
    }
    sb.append(']');
    if (td instanceof TopFieldDocs) {
      sb.append(" sort=");
      for (SortField sf : ((TopFieldDocs) td).fields) sb.append(sf).append('|');
    }
    return sb.toString();
  }

  static void runSort(IndexSearcher s, String key, Query q, Sort sort, java.util.Map<String, String> out) {
    out.put(key + " sort", sort.toString() + " needsScores=" + sort.needsScores());
    out.put(key + " top5", tryOp(() -> fhits(s.search(q, 5, sort))));
    out.put(key + " top5scores", tryOp(() -> fhits(s.search(q, 5, sort, true, true))));
    out.put(key + " top5docscores", tryOp(() -> fhits(s.search(q, 5, sort, true, false))));
    out.put(key + " top5max", tryOp(() -> fhits(s.search(q, 5, sort, false, true))));
    out.put(key + " top1000", tryOp(() -> fhits(s.search(q, 1000, sort))));
    out.put(key + " page2", tryOp(() -> {
      TopDocs td = s.search(q, 3, sort);
      if (td.scoreDocs.length == 0) return "none";
      return fhits(s.searchAfter(td.scoreDocs[td.scoreDocs.length - 1], q, 4, sort));
    }));
    out.put(key + " page2scores", tryOp(() -> {
      TopDocs td = s.search(q, 3, sort, true, true);
      if (td.scoreDocs.length == 0) return "none";
      return fhits(s.searchAfter(td.scoreDocs[td.scoreDocs.length - 1], q, 4, sort, true, true));
    }));
    out.put(key + " page3", tryOp(() -> {
      TopDocs td = s.search(q, 3, sort);
      if (td.scoreDocs.length < 3) return "none";
      TopDocs p2 = s.searchAfter(td.scoreDocs[2], q, 3, sort);
      if (p2.scoreDocs.length == 0) return "none";
      return fhits(s.searchAfter(p2.scoreDocs[p2.scoreDocs.length - 1], q, 3, sort, true, false));
    }));
    out.put(key + " collector", tryOp(() -> {
      TopFieldCollector c = TopFieldCollector.create(sort, 5, true, true, true);
      s.search(q, c);
      TopFieldCollector c2 = TopFieldCollector.create(sort, 5, false, false, false);
      s.search(q, c2);
      return fhits(c.topDocs()) + " nofill=" + fhits(c2.topDocs()) + " page2=" + fhits(c.topDocs(2, 2));
    }));
  }

  static String sortDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      // doc values fields (consistent type over all segments)
      java.util.Map<String, DocValuesType> dvs = new java.util.TreeMap<>();
      java.util.Set<String> bad = new java.util.HashSet<>();
      for (LeafReaderContext ctx : r.leaves()) {
        for (FieldInfo fi : ctx.reader().getFieldInfos()) {
          if (fi.getDocValuesType() == DocValuesType.NONE) continue;
          DocValuesType old = dvs.put(fi.name, fi.getDocValuesType());
          if (old != null && old != fi.getDocValuesType()) bad.add(fi.name);
        }
      }
      for (String b : bad) dvs.remove(b);
      String textField = null;
      for (String f : MultiFields.getFields(r)) { textField = f; break; }
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity()};
      String[] simNames = {"default", "bm25"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        out.put("dvfields", dvs.toString());
        List<Query> queries = new ArrayList<>();
        queries.add(new MatchAllDocsQuery());
        if (textField != null) {
          List<Term> ts = pickTerms(r, textField);
          if (!ts.isEmpty()) queries.add(new TermQuery(ts.get(ts.size() / 2)));
          if (ts.size() >= 2) queries.add(bq(0, false, 1f, BooleanClause.Occur.SHOULD, new TermQuery(ts.get(0)), BooleanClause.Occur.SHOULD, new TermQuery(ts.get(ts.size() - 1))));
        }
        int qi = 0;
        for (Query q : queries) {
          String Q = "q" + (qi++) + ":";
          runSort(s, Q + "relevance", q, Sort.RELEVANCE, out);
          runSort(s, Q + "indexorder", q, Sort.INDEXORDER, out);
          runSort(s, Q + "scoreThenDoc", q, new Sort(SortField.FIELD_SCORE, SortField.FIELD_DOC), out);
          runSort(s, Q + "docRev", q, new Sort(new SortField(null, SortField.Type.DOC, true)), out);
          int fi = 0;
          for (java.util.Map.Entry<String, DocValuesType> e : dvs.entrySet()) {
            if (fi >= 3) break;
            final String f = e.getKey();
            String F = Q + "f" + (fi++) + ":";
            switch (e.getValue()) {
              case NUMERIC:
                for (SortField.Type t : new SortField.Type[] {SortField.Type.LONG, SortField.Type.INT, SortField.Type.DOUBLE, SortField.Type.FLOAT}) {
                  String T = F + t + ":";
                  runSort(s, T + "asc", q, new Sort(new SortField(f, t)), out);
                  runSort(s, T + "desc", q, new Sort(new SortField(f, t, true)), out);
                  SortField mv = new SortField(f, t);
                  mv.setMissingValue(t == SortField.Type.LONG ? (Object) Long.valueOf(Long.MAX_VALUE) : t == SortField.Type.INT ? (Object) Integer.valueOf(Integer.MIN_VALUE) : t == SortField.Type.FLOAT ? (Object) Float.valueOf(1.5f) : (Object) Double.valueOf(-2.5));
                  runSort(s, T + "missing", q, new Sort(mv), out);
                  runSort(s, T + "multi", q, new Sort(new SortField(f, t, true), SortField.FIELD_DOC), out);
                  runSort(s, T + "scoreFirst", q, new Sort(SortField.FIELD_SCORE, new SortField(f, t)), out);
                }
                break;
              case SORTED:
              case BINARY:
                for (SortField.Type t : new SortField.Type[] {SortField.Type.STRING, SortField.Type.STRING_VAL}) {
                  if (t == SortField.Type.STRING && e.getValue() != DocValuesType.SORTED) {
                    runSort(s, F + t + ":asc", q, new Sort(new SortField(f, t)), out);
                    continue;
                  }
                  String T = F + t + ":";
                  runSort(s, T + "asc", q, new Sort(new SortField(f, t)), out);
                  runSort(s, T + "desc", q, new Sort(new SortField(f, t, true)), out);
                  SortField mv = new SortField(f, t);
                  mv.setMissingValue(SortField.STRING_LAST);
                  runSort(s, T + "last", q, new Sort(mv), out);
                  runSort(s, T + "multi", q, new Sort(new SortField(f, t), SortField.FIELD_DOC), out);
                  runSort(s, T + "descScore", q, new Sort(new SortField(f, t, true), SortField.FIELD_SCORE), out);
                }
                break;
              default:
                runSort(s, F + "wrongtype", q, new Sort(new SortField(f, SortField.Type.STRING)), out);
            }
          }
          runSort(s, Q + "nofield", q, new Sort(new SortField("nonexistent_field", SortField.Type.LONG)), out);
          runSort(s, Q + "nofieldstr", q, new Sort(new SortField("nonexistent_field", SortField.Type.STRING)), out);
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static String sortmvDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      // doc values fields (consistent type over all segments)
      java.util.Map<String, DocValuesType> dvs = new java.util.TreeMap<>();
      java.util.Set<String> bad = new java.util.HashSet<>();
      for (LeafReaderContext ctx : r.leaves()) {
        for (FieldInfo fi : ctx.reader().getFieldInfos()) {
          if (fi.getDocValuesType() == DocValuesType.NONE) continue;
          DocValuesType old = dvs.put(fi.name, fi.getDocValuesType());
          if (old != null && old != fi.getDocValuesType()) bad.add(fi.name);
        }
      }
      for (String b : bad) dvs.remove(b);
      String textField = null;
      for (String f : MultiFields.getFields(r)) { textField = f; break; }
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity()};
      String[] simNames = {"default", "bm25"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        out.put("dvfields", dvs.toString());
        List<Query> queries = new ArrayList<>();
        queries.add(new MatchAllDocsQuery());
        if (textField != null) {
          List<Term> ts = pickTerms(r, textField);
          if (!ts.isEmpty()) queries.add(new TermQuery(ts.get(ts.size() / 2)));
          if (ts.size() >= 2) queries.add(bq(0, false, 1f, BooleanClause.Occur.SHOULD, new TermQuery(ts.get(0)), BooleanClause.Occur.SHOULD, new TermQuery(ts.get(ts.size() - 1))));
        }
        int qi = 0;
        for (Query q : queries) {
          String Q = "q" + (qi++) + ":";
          runSort(s, Q + "relevance", q, Sort.RELEVANCE, out);
          runSort(s, Q + "indexorder", q, Sort.INDEXORDER, out);
          runSort(s, Q + "scoreThenDoc", q, new Sort(SortField.FIELD_SCORE, SortField.FIELD_DOC), out);
          runSort(s, Q + "docRev", q, new Sort(new SortField(null, SortField.Type.DOC, true)), out);
          int fi = 0;
          for (java.util.Map.Entry<String, DocValuesType> e : dvs.entrySet()) {
            if (fi >= 4) break;
            final String f = e.getKey();
            String F = Q + "f" + (fi++) + ":";
            for (SortedNumericSelector.Type sel : SortedNumericSelector.Type.values()) {
              for (SortField.Type t : new SortField.Type[] {SortField.Type.LONG, SortField.Type.INT, SortField.Type.DOUBLE, SortField.Type.FLOAT}) {
                String T = F + "sn" + sel + t + ":";
                runSort(s, T + "asc", q, new Sort(new SortedNumericSortField(f, t, false, sel)), out);
                runSort(s, T + "desc", q, new Sort(new SortedNumericSortField(f, t, true, sel)), out);
                SortedNumericSortField mv = new SortedNumericSortField(f, t, false, sel);
                mv.setMissingValue(t == SortField.Type.LONG ? (Object) Long.valueOf(-7L) : t == SortField.Type.INT ? (Object) Integer.valueOf(Integer.MAX_VALUE) : t == SortField.Type.FLOAT ? (Object) Float.valueOf(1.5f) : (Object) Double.valueOf(-2.5));
                runSort(s, T + "missing", q, new Sort(mv), out);
                runSort(s, T + "multi", q, new Sort(new SortedNumericSortField(f, t, true, sel), SortField.FIELD_DOC), out);
              }
            }
            for (SortedSetSelector.Type sel : SortedSetSelector.Type.values()) {
              String T = F + "ss" + sel + ":";
              runSort(s, T + "asc", q, new Sort(new SortedSetSortField(f, false, sel)), out);
              runSort(s, T + "desc", q, new Sort(new SortedSetSortField(f, true, sel)), out);
              SortedSetSortField mFirst = new SortedSetSortField(f, false, sel);
              mFirst.setMissingValue(SortField.STRING_FIRST);
              runSort(s, T + "first", q, new Sort(mFirst), out);
              SortedSetSortField last = new SortedSetSortField(f, false, sel);
              last.setMissingValue(SortField.STRING_LAST);
              runSort(s, T + "last", q, new Sort(last), out);
              runSort(s, T + "multi", q, new Sort(new SortedSetSortField(f, true, sel), SortField.FIELD_SCORE, SortField.FIELD_DOC), out);
            }
          }
          try {
            SortedSetSortField badF = new SortedSetSortField("x", false);
            badF.setMissingValue("nope");
            out.put(Q + "badmissing", "no exception");
          } catch (IllegalArgumentException ex) {
            out.put(Q + "badmissing", "IAE:" + ex.getMessage());
          }
          out.put(Q + "tostrings", new SortedSetSortField("a", true, SortedSetSelector.Type.MIDDLE_MAX) + "|" + new SortedNumericSortField("a", SortField.Type.INT) + "|" + new SortedNumericSortField("a", SortField.Type.DOUBLE, true, SortedNumericSelector.Type.MAX) + "|" + new SortedSetSortField("a", true).equals(new SortedSetSortField("a", true)) + new SortedNumericSortField("a", SortField.Type.INT).equals(new SortedNumericSortField("a", SortField.Type.LONG)));
          runSort(s, Q + "nofield", q, new Sort(new SortField("nonexistent_field", SortField.Type.LONG)), out);
          runSort(s, Q + "nofieldstr", q, new Sort(new SortField("nonexistent_field", SortField.Type.STRING)), out);
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static void lr(IndexSearcher s, String key, String f, Long lo, Long hi, boolean il, boolean iu, java.util.Map<String, String> out) {
    runQuery(s, key, DocValuesRangeQuery.newLongRange(f, lo, hi, il, iu), out);
  }

  static void br(IndexSearcher s, String key, String f, BytesRef lo, BytesRef hi, boolean il, boolean iu, java.util.Map<String, String> out) {
    runQuery(s, key, DocValuesRangeQuery.newBytesRefRange(f, lo, hi, il, iu), out);
  }

  static String dvqDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      java.util.Map<String, DocValuesType> dvs = new java.util.TreeMap<>();
      java.util.Set<String> bad = new java.util.HashSet<>();
      for (LeafReaderContext ctx : r.leaves()) {
        for (FieldInfo fi : ctx.reader().getFieldInfos()) {
          if (fi.getDocValuesType() == DocValuesType.NONE) continue;
          DocValuesType old = dvs.put(fi.name, fi.getDocValuesType());
          if (old != null && old != fi.getDocValuesType()) bad.add(fi.name);
        }
      }
      for (String b : bad) dvs.remove(b);
      String textField = null;
      for (String f : MultiFields.getFields(r)) { textField = f; break; }
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity()};
      String[] simNames = {"default", "bm25"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        out.put("dvfields", dvs.toString());
        runQuery(s, "nofield:fieldvalue", new FieldValueQuery("nonexistent_field"), out);
        runQuery(s, "nofield:range", DocValuesRangeQuery.newLongRange("nonexistent_field", 1L, 5L, true, true), out);
        runQuery(s, "nofield:terms", new DocValuesTermsQuery("nonexistent_field", new BytesRef[] {new BytesRef("a")}), out);
        runQuery(s, "bothnull", DocValuesRangeQuery.newLongRange("x", null, null, true, true), out);
        if (textField != null) {
          List<Term> ts = pickTerms(r, textField);
          if (!ts.isEmpty() && !dvs.isEmpty()) {
            String f0 = dvs.keySet().iterator().next();
            runQuery(s, "combo", bq(0, false, 1f, BooleanClause.Occur.MUST, new TermQuery(ts.get(ts.size() / 2)), BooleanClause.Occur.MUST, new FieldValueQuery(f0)), out);
            runQuery(s, "comboNot", bq(0, false, 1f, BooleanClause.Occur.MUST, new TermQuery(ts.get(ts.size() / 2)), BooleanClause.Occur.MUST_NOT, new FieldValueQuery(f0)), out);
          }
        }
        int fi = 0;
        for (java.util.Map.Entry<String, DocValuesType> e : dvs.entrySet()) {
          if (fi >= 6) break;
          final String f = e.getKey();
          final DocValuesType t = e.getValue();
          String F = "f" + (fi++) + ":";
          out.put(F + "type", t.toString());
          runQuery(s, F + "fieldvalue", new FieldValueQuery(f), out);
          FieldValueQuery boosted = new FieldValueQuery(f);
          boosted.setBoost(2.5f);
          runQuery(s, F + "fvboost", boosted, out);
          runQuery(s, F + "bothnull", DocValuesRangeQuery.newLongRange(f, null, null, true, true), out);
          if (t == DocValuesType.NUMERIC || t == DocValuesType.SORTED_NUMERIC) {
            List<Long> vals = new ArrayList<>();
            for (LeafReaderContext ctx : r.leaves()) {
              SortedNumericDocValues v = DocValues.getSortedNumeric(ctx.reader(), f);
              for (int d = 0; d < ctx.reader().maxDoc() && vals.size() < 400; d++) {
                v.setDocument(d);
                for (int i = 0; i < v.count(); i++) vals.add(v.valueAt(i));
              }
            }
            if (vals.isEmpty()) continue;
            java.util.Collections.sort(vals);
            Long min = vals.get(0), med = vals.get(vals.size() / 2), max = vals.get(vals.size() - 1);
            lr(s, F + "closed", f, min, max, true, true, out);
            lr(s, F + "open", f, min, max, false, false, out);
            lr(s, F + "lowerOnly", f, med, null, true, true, out);
            lr(s, F + "lowerOnlyEx", f, med, null, false, true, out);
            lr(s, F + "upperOnly", f, null, med, true, false, out);
            lr(s, F + "upperOnlyEx", f, null, med, true, true, out);
            lr(s, F + "point", f, med, med, true, true, out);
            lr(s, F + "pointOpen", f, med, med, false, true, out);
            lr(s, F + "empty", f, max, min, true, true, out);
            lr(s, F + "minEx", f, Long.MIN_VALUE, Long.MIN_VALUE, false, true, out);
            lr(s, F + "maxEx", f, Long.MAX_VALUE, Long.MAX_VALUE, true, false, out);
            lr(s, F + "all", f, Long.MIN_VALUE, Long.MAX_VALUE, true, true, out);
            Query rq = DocValuesRangeQuery.newLongRange(f, min, med, true, true);
            rq.setBoost(3f);
            runQuery(s, F + "boost", rq, out);
            runQuery(s, F + "bytesOnNumeric", DocValuesRangeQuery.newBytesRefRange(f, new BytesRef("a"), null, true, true), out);
          } else if (t == DocValuesType.SORTED || t == DocValuesType.SORTED_SET) {
            BytesRef b0 = null, bm = null, bl = null;
            for (LeafReaderContext ctx : r.leaves()) {
              SortedSetDocValues v = DocValues.getSortedSet(ctx.reader(), f);
              long n = v.getValueCount();
              if (n > 0) {
                b0 = BytesRef.deepCopyOf(v.lookupOrd(0));
                bm = BytesRef.deepCopyOf(v.lookupOrd(n / 2));
                bl = BytesRef.deepCopyOf(v.lookupOrd(n - 1));
                break;
              }
            }
            if (b0 == null) continue;
            BytesRef none = new BytesRef("zzz-none");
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
            runQuery(s, F + "terms", new DocValuesTermsQuery(f, new BytesRef[] {bl, b0, none, bm}), out);
            runQuery(s, F + "termsDup", new DocValuesTermsQuery(f, new BytesRef[] {bm, bm, b0}), out);
            runQuery(s, F + "termsNone", new DocValuesTermsQuery(f, new BytesRef[] {none}), out);
            runQuery(s, F + "termsEmpty", new DocValuesTermsQuery(f, new BytesRef[0]), out);
            DocValuesTermsQuery tb = new DocValuesTermsQuery(f, new BytesRef[] {b0, bm});
            tb.setBoost(1.5f);
            runQuery(s, F + "termsBoost", tb, out);
            out.put(F + "termsEq", "" + new DocValuesTermsQuery(f, new BytesRef[] {b0, bm}).equals(new DocValuesTermsQuery(f, new BytesRef[] {bm, b0})) + new DocValuesTermsQuery(f, new BytesRef[] {b0}).equals(new DocValuesTermsQuery(f, new BytesRef[] {bm})));
            out.put(F + "rangeEq", "" + DocValuesRangeQuery.newBytesRefRange(f, b0, bm, true, false).equals(DocValuesRangeQuery.newBytesRefRange(f, b0, bm, true, false)) + DocValuesRangeQuery.newBytesRefRange(f, b0, bm, true, false).equals(DocValuesRangeQuery.newBytesRefRange(f, b0, bm, true, true)));
            TermRangeQuery trq = new TermRangeQuery(f, b0, bm, true, true);
            trq.setRewriteMethod(new DocValuesRewriteMethod());
            runQuery(s, F + "mtqRange", trq, out);
            TermRangeQuery trq2 = new TermRangeQuery(f, bm, null, false, true);
            trq2.setRewriteMethod(new DocValuesRewriteMethod());
            runQuery(s, F + "mtqRangeOpen", trq2, out);
            PrefixQuery pq1 = new PrefixQuery(new Term(f, new BytesRef(b0.bytes, b0.offset, Math.min(1, b0.length))));
            pq1.setRewriteMethod(new DocValuesRewriteMethod());
            runQuery(s, F + "mtqPrefix", pq1, out);
            PrefixQuery pq2 = new PrefixQuery(new Term(f, new BytesRef("zzz-none")));
            pq2.setRewriteMethod(new DocValuesRewriteMethod());
            runQuery(s, F + "mtqNone", pq2, out);
            PrefixQuery pq3 = new PrefixQuery(new Term(f, new BytesRef(bm.bytes, bm.offset, Math.min(2, bm.length))));
            pq3.setRewriteMethod(new DocValuesRewriteMethod());
            pq3.setBoost(2f);
            runQuery(s, F + "mtqBoost", pq3, out);
            out.put(F + "rmEq", "" + new DocValuesRewriteMethod().equals(new DocValuesRewriteMethod()) + new DocValuesRewriteMethod().hashCode());
            runQuery(s, F + "numericOnString", DocValuesRangeQuery.newLongRange(f, 1L, 5L, true, true), out);
          }
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static List<Long> numVals(IndexReader r, String f) throws Exception {
    List<Long> vals = new ArrayList<>();
    for (LeafReaderContext ctx : r.leaves()) {
      SortedNumericDocValues v = DocValues.getSortedNumeric(ctx.reader(), f);
      for (int d = 0; d < ctx.reader().maxDoc() && vals.size() < 400; d++) {
        v.setDocument(d);
        for (int i = 0; i < v.count(); i++) vals.add(v.valueAt(i));
      }
    }
    java.util.Collections.sort(vals);
    return vals;
  }

  static BytesRef[] strVals(IndexReader r, String f) throws Exception {
    for (LeafReaderContext ctx : r.leaves()) {
      SortedSetDocValues v = DocValues.getSortedSet(ctx.reader(), f);
      long n = v.getValueCount();
      if (n > 0) return new BytesRef[] {BytesRef.deepCopyOf(v.lookupOrd(0)), BytesRef.deepCopyOf(v.lookupOrd(n / 2)), BytesRef.deepCopyOf(v.lookupOrd(n - 1))};
    }
    return null;
  }

  static String filterDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      java.util.Map<String, DocValuesType> dvs = new java.util.TreeMap<>();
      java.util.Set<String> bad = new java.util.HashSet<>();
      for (LeafReaderContext ctx : r.leaves()) {
        for (FieldInfo fi : ctx.reader().getFieldInfos()) {
          if (fi.getDocValuesType() == DocValuesType.NONE) continue;
          DocValuesType old = dvs.put(fi.name, fi.getDocValuesType());
          if (old != null && old != fi.getDocValuesType()) bad.add(fi.name);
        }
      }
      for (String b : bad) dvs.remove(b);
      String textField = null;
      for (String f : MultiFields.getFields(r)) { textField = f; break; }
      java.util.Map<String, Filter> filters = new java.util.LinkedHashMap<>();
      List<Term> ts = new ArrayList<>();
      if (textField != null) {
        ts = pickTerms(r, textField);
        if (!ts.isEmpty()) {
          Term tm = ts.get(ts.size() / 2), t0 = ts.get(0), tl = ts.get(ts.size() - 1);
          filters.put("qw", new QueryWrapperFilter(new TermQuery(t0)));
          filters.put("qwAll", new QueryWrapperFilter(new MatchAllDocsQuery()));
          filters.put("qwBool", new QueryWrapperFilter(bq(0, false, 1f, BooleanClause.Occur.SHOULD, new TermQuery(t0), BooleanClause.Occur.SHOULD, new TermQuery(tl))));
          filters.put("trf", new TermRangeFilter(textField, t0.bytes(), tl.bytes(), true, true));
          filters.put("trfOpen", new TermRangeFilter(textField, t0.bytes(), tl.bytes(), false, false));
          filters.put("trfLess", TermRangeFilter.Less(textField, tm.bytes()));
          filters.put("trfMore", TermRangeFilter.More(textField, tm.bytes()));
          filters.put("trfStr", TermRangeFilter.newStringRange(textField, null, null, true, true));
          BytesRef pb = tm.bytes();
          filters.put("prefix", new PrefixFilter(new Term(textField, new BytesRef(pb.bytes, pb.offset, Math.min(1, pb.length)))));
          filters.put("prefixNone", new PrefixFilter(new Term(textField, new BytesRef("zzz-none"))));
        }
        filters.put("noFieldPrefix", new PrefixFilter(new Term("nonexistent_field", "a")));
      }
      // numeric (prefix coded) fields
      int nf = 0;
      for (String f : MultiFields.getFields(r)) {
        Terms terms = MultiFields.getTerms(r, f);
        if (terms == null) continue;
        TermsEnum te = terms.iterator();
        BytesRef b = te.next();
        if (b == null || b.length == 0) continue;
        int c0 = b.bytes[b.offset] & 0xff;
        boolean isLong = c0 == 0x20 && b.length == 11, isInt = c0 == 0x60 && b.length == 6;
        if (!isLong && !isInt) continue;
        List<Long> vals = new ArrayList<>();
        do {
          if ((b.bytes[b.offset] & 0xff) != c0) break;
          vals.add(isLong ? NumericUtils.prefixCodedToLong(b) : (long) NumericUtils.prefixCodedToInt(b));
        } while ((b = te.next()) != null && vals.size() < 20000);
        int n = vals.size();
        if (n < 5 || nf >= 2) continue;
        String P = "nrf" + (nf++);
        long lo = vals.get(n / 4), hi = vals.get((3 * n) / 4);
        if (isLong) {
          filters.put(P + "Closed", NumericRangeFilter.newLongRange(f, lo, hi, true, true));
          filters.put(P + "Open", NumericRangeFilter.newLongRange(f, 4, lo, hi, false, false));
          filters.put(P + "Lower", NumericRangeFilter.newLongRange(f, lo, null, true, true));
        } else {
          filters.put(P + "Closed", NumericRangeFilter.newIntRange(f, (int) lo, (int) hi, true, true));
          filters.put(P + "Open", NumericRangeFilter.newIntRange(f, 4, (int) lo, (int) hi, false, false));
          filters.put(P + "Lower", NumericRangeFilter.newIntRange(f, (int) lo, null, true, true));
        }
      }
      int fi = 0;
      for (java.util.Map.Entry<String, DocValuesType> e : dvs.entrySet()) {
        if (fi >= 4) break;
        final String f = e.getKey();
        final DocValuesType t = e.getValue();
        String P = "dv" + (fi++) + ":";
        filters.put(P + "fv", new FieldValueFilter(f));
        filters.put(P + "fvNeg", new FieldValueFilter(f, true));
        if (t == DocValuesType.NUMERIC || t == DocValuesType.SORTED_NUMERIC) {
          List<Long> vals = numVals(r, f);
          if (vals.isEmpty()) continue;
          long min = vals.get(0), med = vals.get(vals.size() / 2), max = vals.get(vals.size() - 1);
          if (t == DocValuesType.NUMERIC) {
            filters.put(P + "long", DocValuesRangeFilter.newLongRange(f, min, max, true, true));
            filters.put(P + "longOpen", DocValuesRangeFilter.newLongRange(f, min, med, false, false));
            filters.put(P + "longLow", DocValuesRangeFilter.newLongRange(f, med, null, true, true));
            filters.put(P + "longUp", DocValuesRangeFilter.newLongRange(f, null, med, true, false));
            filters.put(P + "longPt", DocValuesRangeFilter.newLongRange(f, med, med, true, true));
            filters.put(P + "longEmpty", DocValuesRangeFilter.newLongRange(f, max, min, true, true));
            filters.put(P + "longMaxEx", DocValuesRangeFilter.newLongRange(f, Long.MAX_VALUE, null, false, true));
            filters.put(P + "int", DocValuesRangeFilter.newIntRange(f, (int) min, (int) med, true, true));
            filters.put(P + "intOpen", DocValuesRangeFilter.newIntRange(f, (int) min, (int) med, false, false));
            filters.put(P + "intMaxEx", DocValuesRangeFilter.newIntRange(f, Integer.MAX_VALUE, null, false, true));
            filters.put(P + "float", DocValuesRangeFilter.newFloatRange(f, -1e9f, 1e9f, true, true));
            filters.put(P + "floatOpen", DocValuesRangeFilter.newFloatRange(f, 0.5f, Float.POSITIVE_INFINITY, false, false));
            filters.put(P + "floatInfEx", DocValuesRangeFilter.newFloatRange(f, Float.POSITIVE_INFINITY, null, true, false));
            filters.put(P + "double", DocValuesRangeFilter.newDoubleRange(f, -1e18, 1e18, true, true));
            filters.put(P + "doubleOpen", DocValuesRangeFilter.newDoubleRange(f, null, 0.25, false, false));
            filters.put(P + "doubleInfEx", DocValuesRangeFilter.newDoubleRange(f, null, Double.NEGATIVE_INFINITY, true, false));
            filters.put(P + "wrongType", DocValuesRangeFilter.newStringRange(f, "a", "z", true, true));
          }
        } else if (t == DocValuesType.SORTED || t == DocValuesType.SORTED_SET) {
          BytesRef[] sv = strVals(r, f);
          if (sv == null) continue;
          BytesRef none = new BytesRef("zzz-none");
          if (t == DocValuesType.SORTED) {
            filters.put(P + "bytes", DocValuesRangeFilter.newBytesRefRange(f, sv[0], sv[2], true, true));
            filters.put(P + "bytesOpen", DocValuesRangeFilter.newBytesRefRange(f, sv[0], sv[2], false, false));
            filters.put(P + "bytesLow", DocValuesRangeFilter.newBytesRefRange(f, sv[1], null, true, true));
            filters.put(P + "bytesUp", DocValuesRangeFilter.newBytesRefRange(f, null, sv[1], true, false));
            filters.put(P + "bytesAbsent", DocValuesRangeFilter.newBytesRefRange(f, none, null, true, true));
            filters.put(P + "bytesEmpty", DocValuesRangeFilter.newBytesRefRange(f, sv[2], sv[0], true, true));
            filters.put(P + "string", DocValuesRangeFilter.newStringRange(f, sv[0].utf8ToString(), sv[1].utf8ToString(), true, false));
            filters.put(P + "terms", new DocValuesTermsFilter(f, new BytesRef[] {sv[2], sv[0], none, sv[1]}));
            filters.put(P + "termsNone", new DocValuesTermsFilter(f, new BytesRef[] {none}));
            filters.put(P + "termsEmpty", new DocValuesTermsFilter(f, new BytesRef[0]));
          } else {
            filters.put(P + "ords", DocTermOrdsRangeFilter.newBytesRefRange(f, sv[0], sv[2], true, true));
            filters.put(P + "ordsOpen", DocTermOrdsRangeFilter.newBytesRefRange(f, sv[0], sv[2], false, false));
            filters.put(P + "ordsLow", DocTermOrdsRangeFilter.newBytesRefRange(f, sv[1], null, true, true));
            filters.put(P + "ordsUp", DocTermOrdsRangeFilter.newBytesRefRange(f, null, sv[1], true, false));
            filters.put(P + "ordsAbsent", DocTermOrdsRangeFilter.newBytesRefRange(f, none, null, true, true));
            filters.put(P + "ordsEmpty", DocTermOrdsRangeFilter.newBytesRefRange(f, sv[2], sv[0], true, true));
          }
        }
      }
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity()};
      String[] simNames = {"default", "bm25"};
      FilteredQuery.FilterStrategy[] strats = {FilteredQuery.RANDOM_ACCESS_FILTER_STRATEGY, FilteredQuery.LEAP_FROG_FILTER_FIRST_STRATEGY, FilteredQuery.LEAP_FROG_QUERY_FIRST_STRATEGY, FilteredQuery.QUERY_FIRST_FILTER_STRATEGY};
      String[] stratNames = {"ra", "lfFilterFirst", "lfQueryFirst", "queryFirst"};
      for (int si = 0; si < sims.length; si++) {
        IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        out.put("filters", filters.keySet().toString());
        List<Query> queries = new ArrayList<>();
        queries.add(new MatchAllDocsQuery());
        if (!ts.isEmpty()) {
          queries.add(new TermQuery(ts.get(ts.size() / 2)));
          if (ts.size() >= 2) queries.add(bq(0, false, 1f, BooleanClause.Occur.SHOULD, new TermQuery(ts.get(0)), BooleanClause.Occur.SHOULD, new TermQuery(ts.get(ts.size() - 1))));
        }
        for (java.util.Map.Entry<String, Filter> fe : filters.entrySet()) {
          String K = fe.getKey() + ":";
          Filter flt = fe.getValue();
          runQuery(s, K + "raw", flt, out);
          int qi = 0;
          for (Query q : queries) {
            String Q = K + "q" + (qi++) + ":";
            for (int sti = 0; sti < strats.length; sti++) {
              if (qi == 1 && sti > 0) continue;
              runQuery(s, Q + stratNames[sti], new FilteredQuery(q, flt, strats[sti]), out);
            }
          }
          FilteredQuery boosted = new FilteredQuery(queries.get(queries.size() - 1), flt);
          boosted.setBoost(2.5f);
          runQuery(s, K + "boost", boosted, out);
          out.put(K + "eq", "" + flt.equals(flt) + flt.equals(new MatchAllDocsQuery()) + (new FilteredQuery(queries.get(0), flt).equals(new FilteredQuery(queries.get(0), flt))) + (new FilteredQuery(queries.get(0), flt).equals(new FilteredQuery(queries.get(0), flt, FilteredQuery.QUERY_FIRST_FILTER_STRATEGY))));
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  static class GoldenQR extends QueryRescorer {
    GoldenQR(Query q) { super(q); }
    @Override
    protected float combine(float fp, boolean m, float sp) {
      return (fp * 0.5f) + (m ? sp * 3f : -1f);
    }
  }

  static String collDump(Directory dir) throws Exception {
    if (!DirectoryReader.indexExists(dir)) return "{}";
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      java.util.Map<String, DocValuesType> dvs = new java.util.TreeMap<>();
      java.util.Set<String> bad = new java.util.HashSet<>();
      for (LeafReaderContext ctx : r.leaves()) {
        for (FieldInfo fi : ctx.reader().getFieldInfos()) {
          if (fi.getDocValuesType() == DocValuesType.NONE) continue;
          DocValuesType old = dvs.put(fi.name, fi.getDocValuesType());
          if (old != null && old != fi.getDocValuesType()) bad.add(fi.name);
        }
      }
      for (String b : bad) dvs.remove(b);
      String numField = null, setField = null;
      for (java.util.Map.Entry<String, DocValuesType> e : dvs.entrySet()) {
        if (numField == null && e.getValue() == DocValuesType.NUMERIC) numField = e.getKey();
        if (setField == null && e.getValue() == DocValuesType.SORTED_SET) setField = e.getKey();
      }
      String textField = null;
      for (String f : MultiFields.getFields(r)) { textField = f; break; }
      Similarity[] sims = {new DefaultSimilarity(), new BM25Similarity()};
      String[] simNames = {"default", "bm25"};
      for (int si = 0; si < sims.length; si++) {
        final IndexSearcher s = new IndexSearcher(r);
        s.setSimilarity(sims[si]);
        final java.util.Map<String, String> out = new java.util.LinkedHashMap<>();
        out.put("similarity", sims[si].toString());
        List<Query> queries = new ArrayList<>();
        queries.add(new MatchAllDocsQuery());
        List<Term> ts = new ArrayList<>();
        if (textField != null) {
          ts = pickTerms(r, textField);
          if (!ts.isEmpty()) queries.add(new TermQuery(ts.get(ts.size() / 2)));
          if (ts.size() >= 2) queries.add(bq(0, false, 1f, BooleanClause.Occur.SHOULD, new TermQuery(ts.get(0)), BooleanClause.Occur.SHOULD, new TermQuery(ts.get(ts.size() - 1))));
        }
        Query zero = new ConstantScoreQuery(queries.get(queries.size() - 1));
        zero.setBoost(0f);
        queries.add(zero);
        int qi = 0;
        for (final Query q : queries) {
          final String Q = "q" + (qi++) + ":";
          out.put(Q + "multi", tryOp(() -> {
            TopScoreDocCollector a = TopScoreDocCollector.create(5);
            TotalHitCountCollector b = new TotalHitCountCollector();
            TopScoreDocCollector c = TopScoreDocCollector.create(3);
            Collector m = MultiCollector.wrap(a, null, b, c);
            s.search(q, m);
            return hits(a.topDocs()) + " count=" + b.getTotalHits() + " c=" + hits(c.topDocs()) + " needs=" + m.needsScores() + " same=" + (MultiCollector.wrap(null, b) == b) + " " + (MultiCollector.wrap(b, null) == b);
          }));
          out.put(Q + "multiNoScore", tryOp(() -> {
            TotalHitCountCollector b = new TotalHitCountCollector();
            TotalHitCountCollector c = new TotalHitCountCollector();
            Collector m = MultiCollector.wrap(java.util.Arrays.asList(b, c));
            s.search(q, m);
            return b.getTotalHits() + " " + c.getTotalHits() + " needs=" + m.needsScores();
          }));
          out.put(Q + "multiNone", tryOp(() -> "" + MultiCollector.wrap((Collector) null, null)));
          out.put(Q + "positive", tryOp(() -> {
            TopScoreDocCollector a = TopScoreDocCollector.create(10);
            PositiveScoresOnlyCollector p = new PositiveScoresOnlyCollector(a);
            s.search(q, p);
            return hits(a.topDocs()) + " needs=" + p.needsScores();
          }));
          for (final boolean cs : new boolean[] {true, false}) {
            out.put(Q + "cache" + cs, tryOp(() -> {
              TopScoreDocCollector a = TopScoreDocCollector.create(5);
              CachingCollector cc = CachingCollector.create(a, cs, 50.0);
              s.search(q, cc);
              String res = hits(a.topDocs()) + " cached=" + cc.isCached();
              if (cs) {
                TopScoreDocCollector b = TopScoreDocCollector.create(4);
                cc.replay(b);
                res += " replay=" + hits(b.topDocs());
              }
              TotalHitCountCollector t = new TotalHitCountCollector();
              if (!cs) {
                cc.replay(t);
                res += " replayCount=" + t.getTotalHits();
              }
              return res;
            }));
            out.put(Q + "cacheSmall" + cs, tryOp(() -> {
              TotalHitCountCollector a = new TotalHitCountCollector();
              CachingCollector cc = CachingCollector.create(a, cs, 3);
              s.search(q, cc);
              String res = "count=" + a.getTotalHits() + " cached=" + cc.isCached();
              TotalHitCountCollector t = new TotalHitCountCollector();
              cc.replay(t);
              return res + " replayCount=" + t.getTotalHits();
            }));
            out.put(Q + "cacheStandalone" + cs, tryOp(() -> {
              CachingCollector cc = CachingCollector.create(cs, 10.0);
              s.search(q, cc);
              TopScoreDocCollector b = TopScoreDocCollector.create(4);
              TotalHitCountCollector t = new TotalHitCountCollector();
              cc.replay(cs ? b : t);
              return "cached=" + cc.isCached() + " " + (cs ? hits(b.topDocs()) : "" + t.getTotalHits());
            }));
          }
          out.put(Q + "timeLimit", tryOp(() -> {
            StringBuilder res = new StringBuilder();
            for (int greedy = 0; greedy < 2; greedy++) {
              final Counter clock = Counter.newCounter();
              final int[] n = {0};
              Collector inner = new SimpleCollector() {
                @Override public void collect(int doc) { n[0]++; clock.addAndGet(1); }
                @Override public boolean needsScores() { return false; }
              };
              TimeLimitingCollector tl = new TimeLimitingCollector(inner, clock, 3);
              tl.setGreedy(greedy == 1);
              try {
                s.search(q, tl);
                res.append("done n=").append(n[0]);
              } catch (TimeLimitingCollector.TimeExceededException e) {
                res.append("exceeded n=").append(n[0]).append(" allowed=").append(e.getTimeAllowed()).append(" elapsed=").append(e.getTimeElapsed()).append(" last=").append(e.getLastDocCollected()).append(" msg=").append(e.getMessage());
              }
              res.append(" greedy=").append(tl.isGreedy()).append(';');
            }
            return res.toString();
          }));
          // rescorers: first pass
          final TopDocs td = s.search(q, 20);
          if (td.scoreDocs.length > 0) {
            final Query r2 = ts.isEmpty() ? new MatchAllDocsQuery() : new TermQuery(ts.get(0));
            out.put(Q + "qrescore", tryOp(() -> hits(QueryRescorer.rescore(s, td, r2, 2.0, 5))));
            out.put(Q + "qrescoreAll", tryOp(() -> hits(QueryRescorer.rescore(s, td, r2, 0.1, 100))));
            out.put(Q + "qrescoreCustom", tryOp(() -> {
              GoldenQR qr = new GoldenQR(r2);
              TopDocs rd = qr.rescore(s, td, 7);
              ScoreDoc top = td.scoreDocs[td.scoreDocs.length - 1];
              Explanation fe = s.explain(q, top.doc);
              return hits(rd) + "\n" + qr.explain(s, fe, top.doc) + "\n" + qr.explain(s, fe, 0);
            }));
            final Sort[] sorts = numField != null
              ? new Sort[] {new Sort(new SortField(numField, SortField.Type.LONG, true)), new Sort(SortField.FIELD_SCORE, new SortField(numField, SortField.Type.LONG)), Sort.INDEXORDER}
              : new Sort[] {Sort.INDEXORDER, new Sort(new SortField(null, SortField.Type.DOC, true)), Sort.RELEVANCE};
            for (int i = 0; i < sorts.length; i++) {
              final Sort so = sorts[i];
              out.put(Q + "sortRescore" + i, tryOp(() -> {
                SortRescorer sr = new SortRescorer(so);
                TopDocs rd = sr.rescore(s, td, 6);
                ScoreDoc top = td.scoreDocs[td.scoreDocs.length - 1];
                Explanation fe = s.explain(q, top.doc);
                return fhits(rd) + "\n" + sr.explain(s, fe, top.doc);
              }));
            }
          }
        }
        // NGramPhraseQuery
        if (textField != null) {
          List<List<Term>> rs = runs(r, textField);
          int ri = 0;
          for (List<Term> ru : rs) {
            if (ri >= 3) break;
            for (int n : new int[] {1, 2, 3}) {
              for (int slop : new int[] {0, 1}) {
                for (int len : new int[] {2, 3, 4}) {
                  if (ru.size() < len) continue;
                  NGramPhraseQuery nq = new NGramPhraseQuery(n);
                  nq.setSlop(slop);
                  for (int i = 0; i < len; i++) nq.add(ru.get(i));
                  String K = "ngram" + (ri) + ":n" + n + "s" + slop + "l" + len;
                  out.put(K + " rewrite", tryOp(() -> nq.rewrite(r).toString() + " " + nq.rewrite(r).getClass().getSimpleName()));
                  runQuery(s, K, nq, out);
                }
              }
            }
            NGramPhraseQuery gap = new NGramPhraseQuery(2);
            gap.add(ru.get(0), 0);
            gap.add(ru.get(1), 2);
            gap.add(ru.get(2), 3);
            runQuery(s, "ngram" + ri + ":gap", gap, out);
            NGramPhraseQuery b2 = new NGramPhraseQuery(2);
            b2.add(ru.get(0)); b2.add(ru.get(1)); b2.add(ru.get(2));
            b2.setBoost(3f);
            NGramPhraseQuery b3 = new NGramPhraseQuery(2);
            b3.add(ru.get(0)); b3.add(ru.get(1)); b3.add(ru.get(2));
            b3.setBoost(3f);
            NGramPhraseQuery b4 = new NGramPhraseQuery(3);
            b4.add(ru.get(0)); b4.add(ru.get(1)); b4.add(ru.get(2));
            b4.setBoost(3f);
            out.put("ngram" + ri + ":eq", "" + b2.equals(b3) + b2.equals(b4) + b2.equals(new PhraseQuery()));
            ri++;
          }
        }
        // DocTermOrdsRewriteMethod
        if (setField != null) {
          BytesRef[] sv = strVals(r, setField);
          if (sv != null) {
            PrefixQuery pq = new PrefixQuery(new Term(setField, new BytesRef(sv[1].bytes, sv[1].offset, Math.min(1, sv[1].length))));
            pq.setRewriteMethod(new DocTermOrdsRewriteMethod());
            runQuery(s, "dtor:prefix", pq, out);
            TermRangeQuery trq = new TermRangeQuery(setField, sv[0], sv[2], true, false);
            trq.setRewriteMethod(new DocTermOrdsRewriteMethod());
            runQuery(s, "dtor:range", trq, out);
            out.put("dtor:eq", "" + new DocTermOrdsRewriteMethod().equals(new DocTermOrdsRewriteMethod()) + new DocTermOrdsRewriteMethod().equals(new DocValuesRewriteMethod()) + new DocTermOrdsRewriteMethod().hashCode());
          }
        }
        if (!first) sb.append(',');
        first = false;
        sb.append(GoldenSegments.js(simNames[si])).append(":{");
        boolean f2 = true;
        for (java.util.Map.Entry<String, String> e : out.entrySet()) {
          if (!f2) sb.append(',');
          f2 = false;
          sb.append(GoldenSegments.js(e.getKey())).append(':').append(GoldenSegments.js(sh(e.getValue())));
        }
        sb.append('}');
      }
    }
    return sb.append('}').toString();
  }

  public static void main(String[] args) throws Exception {
    StringBuilder sb = new StringBuilder("{");
    for (int i = 1; i < args.length; i++) {
      Path p = Paths.get(args[i]);
      if (i > 1) sb.append(',');
      sb.append(GoldenSegments.js(p.getFileName().toString())).append(':');
      try (Directory dir = new NIOFSDirectory(p)) {
        sb.append(args[0].equals("bool") ? boolDump(dir) : args[0].equals("phrase") ? phraseDump(dir) : args[0].equals("multi") ? multiDump(dir) : args[0].equals("numeric") ? numericDump(dir) : args[0].equals("sort") ? sortDump(dir) : args[0].equals("sortmv") ? sortmvDump(dir) : args[0].equals("mphrase") ? mphraseDump(dir) : args[0].equals("spans") ? spansDump(dir) : args[0].equals("dismax") ? dismaxDump(dir) : args[0].equals("dvq") ? dvqDump(dir) : args[0].equals("filter") ? filterDump(dir) : args[0].equals("coll") ? collDump(dir) : args[0].equals("qp") ? qpDump(dir) : searchDump(dir));
      } catch (Throwable t) {
        sb.append("{\"error\":").append(GoldenSegments.js(ex(t))).append('}');
      }
    }
    System.out.println(sb.append('}'));
  }
}
