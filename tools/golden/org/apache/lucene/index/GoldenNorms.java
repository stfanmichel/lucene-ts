package org.apache.lucene.index;

import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import org.apache.lucene.analysis.TokenStream;
import org.apache.lucene.analysis.standard.StandardAnalyzer;
import org.apache.lucene.analysis.tokenattributes.CharTermAttribute;
import org.apache.lucene.analysis.tokenattributes.PositionIncrementAttribute;
import org.apache.lucene.codecs.NormsProducer;
import org.apache.lucene.document.Document;
import org.apache.lucene.document.Field;
import org.apache.lucene.document.FieldType;
import org.apache.lucene.document.StringField;
import org.apache.lucene.search.similarities.DefaultSimilarity;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.IOContext;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.Accountable;

/** gen DIR : norms test indexes (every Lucene50 norms encoding). dump DIR... / corrupt DIR... : what the original producer returns. */
public class GoldenNorms {
  static class CountTokens extends TokenStream {
    final int n; int i = 0;
    final CharTermAttribute term = addAttribute(CharTermAttribute.class);
    final PositionIncrementAttribute pos = addAttribute(PositionIncrementAttribute.class);
    CountTokens(int n) { this.n = n; }
    @Override public boolean incrementToken() {
      if (i >= n) return false;
      clearAttributes();
      term.append("w" + (i++ % 7));
      pos.setPositionIncrement(1);
      return true;
    }
    @Override public void reset() { i = 0; }
  }

  /** Same norms as DefaultSimilarity, except for n_delta whose norms do not fit in a byte (forces DELTA_COMPRESSED). Indexing only. */
  static class Sim extends org.apache.lucene.search.similarities.Similarity {
    final DefaultSimilarity def = new DefaultSimilarity();
    @Override public long computeNorm(FieldInvertState state) {
      if (state.getName().equals("n_delta")) return 1000L * state.getLength() + 7;
      if (state.getName().equals("n_many") || state.getName().equals("n_ptable15")) return state.getLength();
      return def.computeNorm(state);
    }
    @Override public SimWeight computeWeight(float boost, org.apache.lucene.search.CollectionStatistics cs, org.apache.lucene.search.TermStatistics... ts) { throw new UnsupportedOperationException(); }
    @Override public SimScorer simScorer(SimWeight w, LeafReaderContext c) throws java.io.IOException { throw new UnsupportedOperationException(); }
  }

  static final FieldType FT = new FieldType();
  static { FT.setIndexOptions(IndexOptions.DOCS); FT.setTokenized(true); FT.setOmitNorms(false); FT.freeze(); }

  static void add(Document d, String name, int len) { if (len > 0) d.add(new Field(name, new CountTokens(len), FT)); }

  static void genOne(String out, String name, int docs, boolean cfs, int[] commits) throws Exception {
    IndexWriterConfig c = new IndexWriterConfig(new StandardAnalyzer());
    c.setUseCompoundFile(cfs);
    c.setMergePolicy(NoMergePolicy.INSTANCE);
    c.setSimilarity(new Sim());
    Random r = new Random(777 + docs);
    try (Directory dir = new NIOFSDirectory(Paths.get(out, name)); IndexWriter w = new IndexWriter(dir, c)) {
      int ci = 0;
      for (int i = 0; i < docs; i++) {
        Document d = new Document();
        add(d, "n_const", 4);
        add(d, "n_two", r.nextBoolean() ? 3 : 6);
        add(d, "n_five", 2 + r.nextInt(5));
        add(d, "n_sixteen", 1 + r.nextInt(16));
        add(d, "n_many", 1 + r.nextInt(60));
        add(d, "n_delta", 1 + r.nextInt(50));
        // present in ~2% of the docs: the common value is 0 (missing) -> INDIRECT
        if (r.nextInt(50) == 0) add(d, "n_ind0", 2 + r.nextInt(6));
        // 97% of the docs have 5 tokens, the rest 3 other values -> PATCHED_BITSET (+ nested)
        add(d, "n_patched", r.nextInt(40) == 0 ? 10 + 10 * r.nextInt(3) : 5);
        // 97% 5 tokens, the rest 1 other value (size == 2) -> PATCHED_BITSET with implicit constant
        add(d, "n_patched2", r.nextInt(40) == 0 ? 9 : 5);
        // three common values cover 98%, 4 rare ones -> PATCHED_TABLE (3 common)
        int pt = r.nextInt(100);
        add(d, "n_ptable", pt < 2 ? 20 + 10 * r.nextInt(4) : 4 + (pt % 3));
        // fifteen common values cover 98%, five rare ones -> PATCHED_TABLE (15 common)
        int p15 = r.nextInt(100);
        add(d, "n_ptable15", p15 < 2 ? 40 + 10 * r.nextInt(5) : 1 + (p15 % 15));
        d.add(new StringField("id", "id" + i, Field.Store.NO));
        w.addDocument(d);
        if (ci < commits.length && i == commits[ci]) { w.commit(); ci++; }
        if (i % 13 == 5) w.deleteDocuments(new Term("id", "id" + (i - 2)));
      }
      w.commit();
    }
  }

  static String dumpIndex(Directory dir) throws Exception {
    SegmentInfos sis = SegmentInfos.readLatestCommit(dir);
    StringBuilder sb = new StringBuilder("{");
    for (int s = 0; s < sis.size(); s++) {
      SegmentInfo si = sis.info(s).info;
      if (s > 0) sb.append(',');
      sb.append(GoldenSegments.js(si.name)).append(":");
      sb.append(dumpSegment(dir, si));
    }
    return sb.append('}').toString();
  }

  static String dumpSegment(Directory dir, SegmentInfo si) throws Exception {
    Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
    try {
      FieldInfos fis = si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
      StringBuilder sb = new StringBuilder("{");
      try (NormsProducer np = si.getCodec().normsFormat().normsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ))) {
        np.checkIntegrity();
        sb.append("\"ram0\":").append(np.ramBytesUsed()).append(",\"toString0\":").append(GoldenSegments.js(np.toString()));
        sb.append(",\"fields\":{");
        boolean first = true;
        for (FieldInfo fi : fis) {
          if (!fi.hasNorms()) continue;
          if (!first) sb.append(',');
          first = false;
          org.apache.lucene.index.NumericDocValues nv = np.getNorms(fi);
          GoldenPostings.Crc c = new GoldenPostings.Crc();
          for (int d = 0; d < si.maxDoc(); d++) c.add("" + nv.get(d));
          // only Accountable instances (Lucene50 norms, BlockPackedReader...) have a deterministic toString / ram; the anonymous
          // NumericDocValues of the old (4.x) producers print as ClassName$N@hash
          boolean acc = nv instanceof Accountable;
          sb.append(GoldenSegments.js(fi.name)).append(":{\"toString\":").append(GoldenSegments.js(acc ? nv.toString() : "n/a"))
            .append(",\"ram\":").append(acc ? ((Accountable) nv).ramBytesUsed() : -1).append(",\"values\":\"").append(c.result()).append("\"");
          sb.append(",\"head\":\"");
          for (int d = 0; d < Math.min(20, si.maxDoc()); d++) sb.append(nv.get(d)).append(' ');
          sb.append("\",\"children\":[");
          boolean f2 = true;
          if (acc) for (Accountable a : ((Accountable) nv).getChildResources()) { if (!f2) sb.append(','); f2 = false; sb.append(GoldenSegments.js(a.toString() + "|" + a.ramBytesUsed())); }
          sb.append("]}");
        }
        sb.append("},\"ram1\":").append(np.ramBytesUsed()).append(",\"toString1\":").append(GoldenSegments.js(np.toString()));
        List<String> ch = new ArrayList<>();
        for (Accountable a : np.getChildResources()) ch.add(a.toString() + "|" + a.ramBytesUsed());
        sb.append(",\"children\":[");
        for (int i = 0; i < ch.size(); i++) sb.append(i > 0 ? "," : "").append(GoldenSegments.js(ch.get(i)));
        sb.append("]");
        // the merge instance reads the same values, without caching them
        try (NormsProducer mi = np.getMergeInstance()) {
          GoldenPostings.Crc c = new GoldenPostings.Crc();
          for (FieldInfo fi : fis) {
            if (!fi.hasNorms()) continue;
            org.apache.lucene.index.NumericDocValues nv = mi.getNorms(fi);
            for (int d = 0; d < si.maxDoc(); d++) c.add(fi.name + " " + nv.get(d));
          }
          sb.append(",\"merge\":\"").append(c.result()).append("\",\"mergeRam\":").append(mi.ramBytesUsed()).append(",\"mergeToString\":").append(GoldenSegments.js(mi.toString()));
        }
        sb.append(",\"ram2\":").append(np.ramBytesUsed());
      }
      return sb.append('}').toString();
    } finally {
      if (si.getUseCompoundFile()) segDir.close();
    }
  }

  static String touch(Directory dir, boolean check) {
    try {
      SegmentInfos sis = SegmentInfos.readLatestCommit(dir);
      GoldenPostings.Crc acc = new GoldenPostings.Crc();
      for (int s = 0; s < sis.size(); s++) {
        SegmentInfo si = sis.info(s).info;
        Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
        try {
          FieldInfos fis = si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
          try (NormsProducer np = si.getCodec().normsFormat().normsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ))) {
            if (check) np.checkIntegrity();
            else for (FieldInfo fi : fis) if (fi.hasNorms()) {
              org.apache.lucene.index.NumericDocValues nv = np.getNorms(fi);
              for (int d = 0; d < si.maxDoc(); d++) acc.add(fi.name + " " + nv.get(d));
            }
          }
        } finally {
          if (si.getUseCompoundFile()) segDir.close();
        }
      }
      return "OK " + acc.result();
    } catch (Throwable t) {
      return "EX:" + t.getClass().getSimpleName() + ":" + GoldenSegments.stripResource(t.getMessage());
    }
  }

  static void corrupt(String[] args) throws Exception {
    Path tmp = java.nio.file.Files.createTempDirectory("goldencorrupt");
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    for (int a = 1; a < args.length; a++) {
      Path src = Paths.get(args[a]);
      List<String> names = new ArrayList<>();
      try (java.nio.file.DirectoryStream<Path> ds = java.nio.file.Files.newDirectoryStream(src)) { for (Path p : ds) names.add(p.getFileName().toString()); }
      java.util.Collections.sort(names);
      for (String n : names) {
        if (!(n.endsWith(".nvd") || n.endsWith(".nvm") || n.endsWith(".cfs") || n.endsWith(".cfe"))) continue;
        if (!n.startsWith("_0")) continue;
        long len = src.resolve(n).toFile().length();
        java.util.LinkedHashSet<String> muts = new java.util.LinkedHashSet<>();
        for (long off : new long[] {0, 3, 4, 8, 13, 20, 24, 30, 33, 40, 60, 100, 300, len / 5, len / 3, len / 2, 2 * len / 3, len - 40, len - 17, len - 9, len - 1}) if (off >= 0 && off < len) muts.add("x" + off);
        for (long cut : new long[] {len - 1, len - 16, len - 17, len - 100, len / 2, 100, 40, 20, 0}) if (cut >= 0 && cut < len) muts.add("t" + cut);
        for (String m : muts) {
          Path d = tmp.resolve("w");
          if (java.nio.file.Files.exists(d)) try (java.nio.file.DirectoryStream<Path> ds = java.nio.file.Files.newDirectoryStream(d)) { for (Path p : ds) java.nio.file.Files.delete(p); }
          GoldenSegments.copyDir(src, d);
          Path f = d.resolve(n);
          byte[] data = java.nio.file.Files.readAllBytes(f);
          int v = Integer.parseInt(m.substring(1));
          if (m.charAt(0) == 'x') data[v] ^= 0x55; else data = java.util.Arrays.copyOf(data, v);
          java.nio.file.Files.write(f, data);
          String read, check;
          try (Directory dir = new NIOFSDirectory(d)) { read = touch(dir, false); check = touch(dir, true); }
          if (!first) sb.append(',');
          first = false;
          sb.append(GoldenSegments.js(src.getFileName() + "/" + n + "/" + m)).append(':').append(GoldenSegments.js(read + " || " + check));
        }
      }
    }
    System.out.println(sb.append('}'));
  }

  public static void main(String[] args) throws Exception {
    if (args[0].equals("gen")) {
      genOne(args[1], "norms-cfs", 1500, true, new int[] {599, 1199});
      genOne(args[1], "norms-nocfs", 700, false, new int[] {299});
      return;
    }
    if (args[0].equals("corrupt")) { corrupt(args); return; }
    StringBuilder sb = new StringBuilder("{");
    for (int i = 1; i < args.length; i++) {
      Path p = Paths.get(args[i]);
      if (i > 1) sb.append(',');
      sb.append(GoldenSegments.js(p.getFileName().toString())).append(':');
      try (Directory dir = new NIOFSDirectory(p)) { sb.append(dumpIndex(dir)); }
      catch (Throwable t) { sb.append("{\"error\":").append(GoldenSegments.js(t.getClass().getSimpleName() + ":" + t.getMessage())).append('}'); }
    }
    System.out.println(sb.append('}'));
  }
}
