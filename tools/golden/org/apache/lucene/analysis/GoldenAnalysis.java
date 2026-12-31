package org.apache.lucene.analysis;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.Base64;
import org.apache.lucene.analysis.core.*;
import org.apache.lucene.analysis.standard.*;
import org.apache.lucene.analysis.tokenattributes.*;
import org.apache.lucene.analysis.util.*;

/** Golden token dumps of the analysis chain (differential test source for the TypeScript port). */
public class GoldenAnalysis {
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

  static String dump(Analyzer a, String text) throws IOException {
    StringBuilder sb = new StringBuilder();
    try (TokenStream ts = a.tokenStream("f", text)) {
      CharTermAttribute t = ts.addAttribute(CharTermAttribute.class);
      OffsetAttribute o = ts.addAttribute(OffsetAttribute.class);
      PositionIncrementAttribute p = ts.addAttribute(PositionIncrementAttribute.class);
      PositionLengthAttribute pl = ts.addAttribute(PositionLengthAttribute.class);
      TypeAttribute ty = ts.addAttribute(TypeAttribute.class);
      ts.reset();
      while (ts.incrementToken()) {
        sb.append(t.toString()).append('\t').append(o.startOffset()).append('\t').append(o.endOffset()).append('\t')
          .append(p.getPositionIncrement()).append('\t').append(pl.getPositionLength()).append('\t').append(ty.type()).append('\n');
      }
      ts.end();
      sb.append("END\t").append(o.startOffset()).append('\t').append(o.endOffset()).append('\t').append(p.getPositionIncrement()).append('\n');
    }
    return sb.toString();
  }

  public static void main(String[] args) throws Exception {
    List<String> texts = new ArrayList<>();
    for (String line : Files.readAllLines(Paths.get(args[0]), StandardCharsets.US_ASCII)) {
      texts.add(new String(Base64.getDecoder().decode(line), StandardCharsets.UTF_16LE));
    }
    Map<String, Analyzer> analyzers = new LinkedHashMap<>();
    analyzers.put("standard", new StandardAnalyzer());
    StandardAnalyzer small = new StandardAnalyzer();
    small.setMaxTokenLength(5);
    analyzers.put("standard5", small);
    StandardAnalyzer nostop = new StandardAnalyzer(CharArraySet.EMPTY_SET);
    analyzers.put("standardNoStop", nostop);
    analyzers.put("stop", new StopAnalyzer());
    analyzers.put("simple", new SimpleAnalyzer());
    analyzers.put("whitespace", new WhitespaceAnalyzer());
    analyzers.put("keyword", new KeywordAnalyzer());
    StringBuilder out = new StringBuilder("{\n");
    boolean first = true;
    for (Map.Entry<String, Analyzer> e : analyzers.entrySet()) {
      for (int pass = 0; pass < 2; pass++) { // second pass exercises reuse
        for (int i = 0; i < texts.size(); i++) {
          if (pass == 1 && i % 3 != 0) continue;
          String key = e.getKey() + "|" + pass + "|" + i;
          String val;
          try { val = dump(e.getValue(), texts.get(i)); } catch (Throwable t) { val = "ERROR " + t; }
          if (!first) out.append(",\n");
          first = false;
          out.append(esc(key)).append(": ").append(esc(val));
        }
      }
    }
    // sets
    CharArraySet cs = new CharArraySet(4, true);
    for (String w : new String[]{"Zeta", "alpha", "BETA", "gamma", "Delta", "epsilon", "ÉCOLE", "straße", "İ", "x1", "x2", "x3", "x4", "x5", "x6", "x7", "x8", "x9"}) cs.add(w);
    out.append(",\n").append(esc("set|ci")).append(": ").append(esc(cs.toString() + "|" + cs.size() + "|" + cs.contains("zeta") + cs.contains("école") + cs.contains("i") + cs.contains("nope")));
    CharArraySet cs2 = new CharArraySet(4, false);
    for (String w : new String[]{"Zeta", "alpha", "BETA", "gamma"}) cs2.add(w);
    out.append(",\n").append(esc("set|cs")).append(": ").append(esc(cs2.toString() + "|" + cs2.size() + "|" + cs2.contains("zeta") + cs2.contains("Zeta") + cs2.add("alpha") + cs2.add("new")));
    out.append(",\n").append(esc("set|stop")).append(": ").append(esc(StopAnalyzer.ENGLISH_STOP_WORDS_SET.toString()));
    CharArrayMap<Integer> cm = new CharArrayMap<>(2, true);
    for (int i = 0; i < 20; i++) cm.put("Key" + i, i);
    out.append(",\n").append(esc("map")).append(": ").append(esc(cm.toString() + "|" + cm.get("KEY7") + "|" + cm.get("key20") + "|" + cm.size()));
    out.append("\n}\n");
    System.out.print(out);
  }
}
