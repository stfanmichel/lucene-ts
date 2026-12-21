package org.apache.lucene.index;

import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;

import org.apache.lucene.search.*;
import org.apache.lucene.search.similarities.BM25Similarity;
import org.apache.lucene.search.similarities.DefaultSimilarity;
import org.apache.lucene.search.similarities.Similarity;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.BytesRef;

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

  public static void main(String[] args) throws Exception {
    StringBuilder sb = new StringBuilder("{");
    for (int i = 1; i < args.length; i++) {
      Path p = Paths.get(args[i]);
      if (i > 1) sb.append(',');
      sb.append(GoldenSegments.js(p.getFileName().toString())).append(':');
      try (Directory dir = new NIOFSDirectory(p)) {
        sb.append(args[0].equals("bool") ? boolDump(dir) : searchDump(dir));
      } catch (Throwable t) {
        sb.append("{\"error\":").append(GoldenSegments.js(ex(t))).append('}');
      }
    }
    System.out.println(sb.append('}'));
  }
}
