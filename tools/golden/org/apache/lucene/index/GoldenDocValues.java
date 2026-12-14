package org.apache.lucene.index;

import java.io.IOException;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import org.apache.lucene.analysis.standard.StandardAnalyzer;
import org.apache.lucene.codecs.DocValuesProducer;
import org.apache.lucene.document.BinaryDocValuesField;
import org.apache.lucene.document.Document;
import org.apache.lucene.document.Field;
import org.apache.lucene.document.NumericDocValuesField;
import org.apache.lucene.document.SortedDocValuesField;
import org.apache.lucene.document.SortedNumericDocValuesField;
import org.apache.lucene.document.SortedSetDocValuesField;
import org.apache.lucene.document.StringField;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.IOContext;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.Accountable;
import org.apache.lucene.util.Bits;
import org.apache.lucene.util.BytesRef;

/** gen DIR : doc values test indexes (every Lucene50 doc values encoding). dump DIR... / corrupt DIR... : what the original producer returns. */
public class GoldenDocValues {
  static BytesRef br(String s) { return new BytesRef(s); }

  static byte[] randBytes(Random r, int len) { byte[] b = new byte[len]; r.nextBytes(b); return b; }

  static String term(Random r, int i, boolean longOnes) {
    StringBuilder sb = new StringBuilder(String.format("t%07d", i));
    int extra = r.nextInt(12);
    if (longOnes && r.nextInt(20) == 0) extra = 280 + r.nextInt(40);
    for (int k = 0; k < extra; k++) sb.append((char) ('a' + r.nextInt(26)));
    return sb.toString();
  }

  static void genOne(String out, String name, int docs, boolean cfs, int[] commits, int bigTerms) throws Exception {
    IndexWriterConfig c = new IndexWriterConfig(new StandardAnalyzer());
    c.setUseCompoundFile(cfs);
    c.setMergePolicy(NoMergePolicy.INSTANCE);
    Random r = new Random(4242 + docs);
    long[] tableVals = new long[20];
    for (int i = 0; i < tableVals.length; i++) tableVals[i] = (1L << 40) * (i + 1) + (i * 3L);
    String[] pool = new String[30];
    for (int i = 0; i < pool.length; i++) pool[i] = "p" + (char) ('a' + i) + (i % 3 == 0 ? "xx" : "");
    // the big terms are the same across segments so that they merge/sort naturally: unique per doc here
    try (Directory dir = new NIOFSDirectory(Paths.get(out, name)); IndexWriter w = new IndexWriter(dir, c)) {
      int ci = 0;
      for (int i = 0; i < docs; i++) {
        Document d = new Document();
        d.add(new NumericDocValuesField("n_const", 42));
        if (r.nextBoolean()) d.add(new NumericDocValuesField("n_constmiss", 7));
        d.add(new NumericDocValuesField("n_delta", (long) r.nextInt(2000001) - 1000000));
        d.add(new NumericDocValuesField("n_gcd", 1000L * r.nextInt(1000000) + 50));
        d.add(new NumericDocValuesField("n_table", tableVals[r.nextInt(tableVals.length)]));
        int e = r.nextInt(3);
        d.add(new NumericDocValuesField("n_extreme", e == 0 ? Long.MIN_VALUE : e == 1 ? Long.MAX_VALUE : 0));
        d.add(new NumericDocValuesField("n_neg", -(long) r.nextInt(300)));
        if (r.nextInt(10) < 7) d.add(new NumericDocValuesField("n_miss", r.nextInt(100000)));
        if (r.nextInt(50) == 0) d.add(new NumericDocValuesField("n_rare", 1L + r.nextInt(5)));
        d.add(new BinaryDocValuesField("b_fixed", new BytesRef(randBytes(r, 8))));
        d.add(new BinaryDocValuesField("b_var", new BytesRef(randBytes(r, r.nextInt(41)))));
        if (r.nextInt(10) < 6) d.add(new BinaryDocValuesField("b_miss", new BytesRef(randBytes(r, 1 + r.nextInt(30)))));
        d.add(new SortedDocValuesField("s_few", br("v" + r.nextInt(5))));
        if (r.nextInt(10) < 3) d.add(new SortedDocValuesField("s_miss", br("m" + r.nextInt(300))));
        d.add(new SortedDocValuesField("s_fixed", br(String.format("%06d", r.nextInt(100000)))));
        d.add(new SortedDocValuesField("s_big", br(term(r, i * (bigTerms > 0 ? 1 : 0) + (bigTerms > 0 ? 0 : r.nextInt(50)), bigTerms > 0))));
        int nss = 1 + r.nextInt(4);
        for (int k = 0; k < nss; k++) d.add(new SortedSetDocValuesField("ss_multi", br(pool[r.nextInt(pool.length)])));
        d.add(new SortedSetDocValuesField("ss_single", br("one" + r.nextInt(40))));
        if (r.nextInt(10) < 4) { int n = 1 + r.nextInt(3); for (int k = 0; k < n; k++) d.add(new SortedSetDocValuesField("ss_miss", br("x" + r.nextInt(500)))); }
        if (bigTerms > 0) { int n = 1 + r.nextInt(3); for (int k = 0; k < n; k++) d.add(new SortedSetDocValuesField("ss_big", br(term(r, r.nextInt(bigTerms), true)))); }
        int nsn = r.nextInt(5);
        for (int k = 0; k < nsn; k++) d.add(new SortedNumericDocValuesField("sn_multi", r.nextBoolean() ? r.nextLong() : r.nextInt(100) - 50));
        d.add(new SortedNumericDocValuesField("sn_single", r.nextInt(1000) - 500));
        if (r.nextInt(10) < 5) d.add(new SortedNumericDocValuesField("sn_miss", r.nextInt(1000)));
        d.add(new StringField("id", "id" + i, Field.Store.NO));
        w.addDocument(d);
        if (ci < commits.length && i == commits[ci]) { w.commit(); ci++; }
        if (i % 13 == 5) w.deleteDocuments(new Term("id", "id" + (i - 2)));
      }
      w.commit();
    }
  }

  /** description|ram, then the children (recursively) between braces */
  static String tree(Accountable a, int depth) {
    StringBuilder sb = new StringBuilder(a.toString() + "|" + a.ramBytesUsed());
    if (depth > 0) {
      java.util.Collection<Accountable> cs = a.getChildResources();
      if (cs != null && !cs.isEmpty()) {
        sb.append('{');
        boolean f = true;
        for (Accountable c : cs) { if (!f) sb.append(';'); f = false; sb.append(tree(c, depth - 1)); }
        sb.append('}');
      }
    }
    return sb.toString();
  }

  static String hexOf(BytesRef b) { return GoldenPostings.h(b); }

  static BytesRef copy(BytesRef b) { return BytesRef.deepCopyOf(b); }

  static List<BytesRef> probes(int vc, java.util.function.IntFunction<BytesRef> lookup) {
    List<BytesRef> ps = new ArrayList<>();
    ps.add(new BytesRef());
    ps.add(new BytesRef(new byte[] {(byte) 0xff, (byte) 0xff, (byte) 0xff}));
    int step = Math.max(1, vc / 48);
    for (int o = 0; o < vc; o += step) {
      BytesRef t = copy(lookup.apply(o));
      ps.add(t);
      byte[] plus = new byte[t.length + 1];
      System.arraycopy(t.bytes, t.offset, plus, 0, t.length);
      ps.add(new BytesRef(plus));
      if (t.length > 0) ps.add(new BytesRef(java.util.Arrays.copyOfRange(t.bytes, t.offset, t.offset + t.length - 1)));
    }
    if (vc > 0) { // the very last term, and one past it
      BytesRef t = copy(lookup.apply(vc - 1));
      ps.add(t);
      byte[] plus = new byte[t.length + 1];
      System.arraycopy(t.bytes, t.offset, plus, 0, t.length);
      plus[t.length] = (byte) 0x7f;
      ps.add(new BytesRef(plus));
    }
    return ps;
  }

  static String ex(Throwable t) {
    while (t instanceof RuntimeException && t.getCause() instanceof IOException) t = t.getCause();
    return "EX:" + t.getClass().getSimpleName() + ":" + GoldenSegments.stripResource(t.getMessage());
  }

  static String termsEnumDump(TermsEnum te, long vc, List<BytesRef> ps, TermsEnumFactory f) throws IOException {
    GoldenPostings.Crc c = new GoldenPostings.Crc();
    te = f.make();
    BytesRef t;
    long n = 0;
    while ((t = te.next()) != null) { c.add(te.ord() + " " + hexOf(t)); if (++n > 100000) break; }
    c.add("after-end ord=" + te.ord());
    try { c.add("totalTermFreq=" + te.totalTermFreq()); } catch (Throwable x) { c.add("totalTermFreq " + ex(x)); }
    try { te.docFreq(); c.add("docFreq ok"); } catch (Throwable x) { c.add("docFreq " + ex(x)); }
    try { te.postings(null, null, 0); c.add("postings ok"); } catch (Throwable x) { c.add("postings " + ex(x)); }
    te = f.make();
    for (BytesRef p : ps) {
      TermsEnum.SeekStatus st = te.seekCeil(p);
      c.add("ceil " + hexOf(p) + " " + st + (st == TermsEnum.SeekStatus.END ? "" : " " + te.ord() + " " + hexOf(te.term())));
      boolean ok = te.seekExact(p);
      c.add("exact " + hexOf(p) + " " + ok + (ok ? " " + te.ord() : ""));
      if (ok) {
        try {
          TermState ts = te.termState();
          te.seekExact(p, ts);
          c.add("state ok " + te.ord());
        } catch (Throwable x) { c.add("state " + ex(x)); }
      }
    }
    te = f.make();
    int step = (int) Math.max(1, vc / 40);
    for (long o = vc - 1; o >= 0; o -= step) { te.seekExact(o); c.add("ord " + o + " " + hexOf(te.term()) + " " + te.ord()); }
    for (long o = 0; o < vc; o += step) { te.seekExact(o); c.add("ord " + o + " " + hexOf(te.term()) + " " + te.ord()); BytesRef nx = te.next(); c.add("nx " + (nx == null ? "null" : hexOf(nx))); }
    return c.result();
  }

  interface TermsEnumFactory { TermsEnum make() throws IOException; }

  static String bitsDump(Bits b, int maxDoc) {
    GoldenPostings.Crc c = new GoldenPostings.Crc();
    for (int d = 0; d < maxDoc; d++) c.add(d + " " + b.get(d));
    return c.result() + " len=" + b.length();
  }

  /** every observable of one field, as "k=v" segments, deterministic and exhaustive */
  static String dumpField(DocValuesProducer p, FieldInfo fi, int maxDoc) throws IOException {
    StringBuilder sb = new StringBuilder();
    sb.append("type=").append(fi.getDocValuesType());
    switch (fi.getDocValuesType()) {
      case NUMERIC: {
        NumericDocValues nv = p.getNumeric(fi);
        GoldenPostings.Crc c = new GoldenPostings.Crc();
        for (int d = 0; d < maxDoc; d++) c.add(d + " " + nv.get(d));
        sb.append(" values=").append(c.result());
        break;
      }
      case BINARY: {
        BinaryDocValues bv = p.getBinary(fi);
        GoldenPostings.Crc c = new GoldenPostings.Crc();
        for (int d = 0; d < maxDoc; d++) c.add(d + " " + hexOf(bv.get(d)));
        sb.append(" values=").append(c.result());
        break;
      }
      case SORTED: {
        final SortedDocValues sv = p.getSorted(fi);
        GoldenPostings.Crc c = new GoldenPostings.Crc();
        for (int d = 0; d < maxDoc; d++) c.add(d + " " + sv.getOrd(d) + " " + hexOf(sv.get(d)));
        int vc = sv.getValueCount();
        sb.append(" vc=").append(vc).append(" values=").append(c.result());
        GoldenPostings.Crc o = new GoldenPostings.Crc();
        for (int k = 0; k < vc; k++) o.add(k + " " + hexOf(sv.lookupOrd(k)));
        sb.append(" ords=").append(o.result());
        List<BytesRef> ps = probes(vc, sv::lookupOrd);
        GoldenPostings.Crc lt = new GoldenPostings.Crc();
        for (BytesRef b : ps) lt.add(hexOf(b) + " " + sv.lookupTerm(b));
        sb.append(" lookups=").append(lt.result());
        sb.append(" te=").append(termsEnumDump(null, vc, ps, sv::termsEnum));
        break;
      }
      case SORTED_SET: {
        final SortedSetDocValues ss = p.getSortedSet(fi);
        GoldenPostings.Crc c = new GoldenPostings.Crc();
        for (int d = 0; d < maxDoc; d++) {
          ss.setDocument(d);
          StringBuilder l = new StringBuilder(d + ":");
          long ord;
          List<Long> ords = new ArrayList<>();
          while ((ord = ss.nextOrd()) != SortedSetDocValues.NO_MORE_ORDS) { l.append(' ').append(ord); ords.add(ord); }
          if (ss instanceof RandomAccessOrds) {
            RandomAccessOrds ra = (RandomAccessOrds) ss;
            l.append(" card=").append(ra.cardinality());
            for (int k = 0; k < ra.cardinality(); k++) l.append(" at").append(k).append('=').append(ra.ordAt(k));
          }
          c.add(l.toString());
        }
        long vc = ss.getValueCount();
        sb.append(" vc=").append(vc).append(" singleton=").append(DocValues.unwrapSingleton(ss) != null).append(" values=").append(c.result());
        GoldenPostings.Crc o = new GoldenPostings.Crc();
        for (long k = 0; k < vc; k++) o.add(k + " " + hexOf(ss.lookupOrd(k)));
        sb.append(" ords=").append(o.result());
        List<BytesRef> ps = probes((int) vc, k -> ss.lookupOrd(k));
        GoldenPostings.Crc lt = new GoldenPostings.Crc();
        for (BytesRef b : ps) lt.add(hexOf(b) + " " + ss.lookupTerm(b));
        sb.append(" lookups=").append(lt.result());
        sb.append(" te=").append(termsEnumDump(null, vc, ps, ss::termsEnum));
        break;
      }
      case SORTED_NUMERIC: {
        SortedNumericDocValues sn = p.getSortedNumeric(fi);
        GoldenPostings.Crc c = new GoldenPostings.Crc();
        for (int d = 0; d < maxDoc; d++) {
          sn.setDocument(d);
          StringBuilder l = new StringBuilder(d + ": n=" + sn.count());
          for (int k = 0; k < sn.count(); k++) l.append(' ').append(sn.valueAt(k));
          c.add(l.toString());
        }
        sb.append(" singleton=").append(DocValues.unwrapSingleton(sn) != null).append(" values=").append(c.result());
        break;
      }
      default:
        throw new AssertionError();
    }
    sb.append(" dwf=").append(bitsDump(p.getDocsWithField(fi), maxDoc));
    return sb.toString();
  }

  static String dumpSegment(Directory dir, SegmentInfo si) throws Exception {
    Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
    try {
      FieldInfos fis = si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
      if (!fis.hasDocValues()) return "{\"none\":true}";
      StringBuilder sb = new StringBuilder("{");
      try (DocValuesProducer p = si.getCodec().docValuesFormat().fieldsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ))) {
        p.checkIntegrity();
        sb.append("\"ram0\":").append(p.ramBytesUsed()).append(",\"toString0\":").append(GoldenSegments.js(p.toString())).append(",\"fields\":{");
        boolean first = true;
        for (FieldInfo fi : fis) {
          if (fi.getDocValuesType() == DocValuesType.NONE) continue;
          if (!first) sb.append(',');
          first = false;
          sb.append(GoldenSegments.js(fi.name)).append(":{\"dump\":").append(GoldenSegments.js(dumpField(p, fi, si.maxDoc()))).append(",\"ram\":").append(p.ramBytesUsed()).append('}');
        }
        sb.append("},\"ram1\":").append(p.ramBytesUsed()).append(",\"toString1\":").append(GoldenSegments.js(p.toString()));
        sb.append(",\"children\":[");
        boolean f2 = true;
        for (Accountable a : p.getChildResources()) { if (!f2) sb.append(','); f2 = false; sb.append(GoldenSegments.js(tree(a, 4))); }
        sb.append("]");
        try (DocValuesProducer mi = p.getMergeInstance()) {
          GoldenPostings.Crc c = new GoldenPostings.Crc();
          for (FieldInfo fi : fis) {
            if (fi.getDocValuesType() == DocValuesType.NONE) continue;
            c.add(fi.name + " " + dumpField(mi, fi, si.maxDoc()));
          }
          sb.append(",\"merge\":\"").append(c.result()).append("\",\"mergeRam\":").append(mi.ramBytesUsed()).append(",\"mergeToString\":").append(GoldenSegments.js(mi.toString()));
        }
        sb.append(",\"ram2\":").append(p.ramBytesUsed());
      }
      return sb.append('}').toString();
    } finally {
      if (si.getUseCompoundFile()) segDir.close();
    }
  }

  static String dumpIndex(Directory dir) throws Exception {
    SegmentInfos sis = SegmentInfos.readLatestCommit(dir);
    StringBuilder sb = new StringBuilder("{");
    for (int s = 0; s < sis.size(); s++) {
      SegmentInfo si = sis.info(s).info;
      if (s > 0) sb.append(',');
      sb.append(GoldenSegments.js(si.name)).append(":");
      if (!Boolean.getBoolean("dv.all") && !si.getCodec().getName().equals("Lucene50")) sb.append("{\"skipped\":").append(GoldenSegments.js(si.getCodec().getName())).append('}');
      else sb.append(dumpSegment(dir, si));
    }
    return sb.append('}').toString();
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
          if (!fis.hasDocValues()) continue;
          try (DocValuesProducer p = si.getCodec().docValuesFormat().fieldsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ))) {
            if (check) p.checkIntegrity();
            else for (FieldInfo fi : fis) if (fi.getDocValuesType() != DocValuesType.NONE) acc.add(fi.name + " " + dumpField(p, fi, si.maxDoc()));
          }
        } finally {
          if (si.getUseCompoundFile()) segDir.close();
        }
      }
      return "OK " + acc.result();
    } catch (Throwable t) {
      return ex(t);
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
        if (!(n.endsWith(".dvd") || n.endsWith(".dvm") || n.endsWith(".cfs"))) continue;
        if (!n.startsWith("_0")) continue;
        long len = src.resolve(n).toFile().length();
        java.util.LinkedHashSet<String> muts = new java.util.LinkedHashSet<>();
        for (long off : new long[] {0, 3, 4, 8, 13, 20, 24, 30, 33, 40, 50, 60, 100, 300, len / 7, len / 5, len / 3, len / 2, 2 * len / 3, len - 40, len - 17, len - 9, len - 1}) if (off >= 0 && off < len) muts.add("x" + off);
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
      genOne(args[1], "dv-cfs", 3000, true, new int[] {2499}, 4000);
      genOne(args[1], "dv-nocfs", 700, false, new int[] {299}, 0);
      return;
    }
    if (args[0].equals("corrupt")) { corrupt(args); return; }
    StringBuilder sb = new StringBuilder("{");
    for (int i = 1; i < args.length; i++) {
      Path p = Paths.get(args[i]);
      if (i > 1) sb.append(',');
      sb.append(GoldenSegments.js(p.getFileName().toString())).append(':');
      try (Directory dir = new NIOFSDirectory(p)) { sb.append(dumpIndex(dir)); }
      catch (Throwable t) { if (Boolean.getBoolean("dv.trace")) t.printStackTrace(); sb.append("{\"error\":").append(GoldenSegments.js(t.getClass().getSimpleName() + ":" + t.getMessage())).append('}'); }
    }
    System.out.println(sb.append('}'));
  }
}
