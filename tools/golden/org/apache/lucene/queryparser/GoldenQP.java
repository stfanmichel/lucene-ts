package org.apache.lucene.queryparser;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.apache.lucene.analysis.Analyzer;
import org.apache.lucene.analysis.core.*;
import org.apache.lucene.analysis.standard.StandardAnalyzer;
import org.apache.lucene.document.DateTools;
import org.apache.lucene.queryparser.classic.*;
import org.apache.lucene.search.*;

/** Golden parse results of the classic query parser (differential test source for the TypeScript port). */
public class GoldenQP {
  static String esc(String s) {
    StringBuilder sb = new StringBuilder("\"");
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '"') sb.append("\\\"");
      else if (c == '\\') sb.append("\\\\");
      else if (c >= 0x20 && c < 0x7f) sb.append(c);
      else sb.append(String.format("\\u%04x", (int) c));
    }
    return sb.append('"').toString();
  }

  static String run(QueryParser qp, String q) {
    try {
      Query query = qp.parse(q);
      return query.getClass().getSimpleName() + "|" + query.toString("body") + "|" + query.getBoost();
    } catch (Throwable t) {
      return "ERR|" + t.getClass().getSimpleName() + "|" + t.getMessage();
    }
  }

  public static void main(String[] args) throws Exception {
    List<String> queries = Files.readAllLines(Paths.get(args[0]), StandardCharsets.UTF_8);
    Map<String, QueryParser> parsers = new LinkedHashMap<>();
    parsers.put("std", new QueryParser("body", new StandardAnalyzer()));
    QueryParser and = new QueryParser("body", new StandardAnalyzer());
    and.setDefaultOperator(QueryParser.Operator.AND);
    parsers.put("and", and);
    QueryParser lead = new QueryParser("body", new StandardAnalyzer(CharArraySetHolder.EMPTY));
    lead.setAllowLeadingWildcard(true);
    lead.setLowercaseExpandedTerms(false);
    parsers.put("lead", lead);
    QueryParser auto = new QueryParser("body", new WhitespaceAnalyzer());
    auto.setAutoGeneratePhraseQueries(true);
    auto.setPhraseSlop(2);
    auto.setFuzzyPrefixLength(1);
    auto.setFuzzyMinSim(1f);
    parsers.put("auto", auto);
    QueryParser an = new QueryParser("body", new SimpleAnalyzer());
    an.setAnalyzeRangeTerms(true);
    parsers.put("analyzeRange", an);
    QueryParser dates = new QueryParser("body", new StandardAnalyzer());
    dates.setDateResolution(DateTools.Resolution.DAY);
    dates.setDateResolution("title", DateTools.Resolution.YEAR);
    dates.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
    parsers.put("dates", dates);
    QueryParser keyword = new QueryParser("body", new KeywordAnalyzer());
    parsers.put("keyword", keyword);
    Map<String, Float> boosts = new HashMap<>();
    boosts.put("title", 2f);
    parsers.put("multi", new MultiFieldQueryParser(new String[]{"title", "body"}, new StandardAnalyzer(), boosts));
    parsers.put("multiAnd", new MultiFieldQueryParser(new String[]{"title", "body", "tags"}, new SimpleAnalyzer()));

    StringBuilder out = new StringBuilder("{\n");
    boolean first = true;
    for (Map.Entry<String, QueryParser> e : parsers.entrySet()) {
      if (e.getKey().equals("multiAnd")) e.getValue().setDefaultOperator(QueryParser.Operator.AND);
      for (int i = 0; i < queries.size(); i++) {
        if (!first) out.append(",\n");
        first = false;
        out.append(esc(e.getKey() + "|" + i)).append(": ").append(esc(run(e.getValue(), queries.get(i))));
      }
    }
    // static helpers
    out.append(",\n").append(esc("escape")).append(": ").append(esc(QueryParser.escape("a+b-c&&d||e!f(g)h{i}j[k]l^m\"n~o*p?q:r\\s/t u")));
    String[] fields = {"title", "body"};
    String[] mq = {"foo bar", "baz*"};
    String r1, r2, r3;
    try { r1 = MultiFieldQueryParser.parse(mq, fields, new StandardAnalyzer()).toString(); } catch (Throwable t) { r1 = "ERR " + t; }
    try { r2 = MultiFieldQueryParser.parse("foo bar", fields, new BooleanClause.Occur[]{BooleanClause.Occur.MUST, BooleanClause.Occur.MUST_NOT}, new StandardAnalyzer()).toString(); } catch (Throwable t) { r2 = "ERR " + t; }
    try { r3 = MultiFieldQueryParser.parse(mq, fields, new BooleanClause.Occur[]{BooleanClause.Occur.SHOULD, BooleanClause.Occur.MUST}, new StandardAnalyzer()).toString(); } catch (Throwable t) { r3 = "ERR " + t; }
    out.append(",\n").append(esc("multiStatic")).append(": ").append(esc(r1 + "|" + r2 + "|" + r3));
    out.append("\n}\n");
    System.out.print(out);
  }
}

class CharArraySetHolder {
  static final org.apache.lucene.analysis.util.CharArraySet EMPTY = org.apache.lucene.analysis.util.CharArraySet.EMPTY_SET;
}
