package org.apache.lucene.index;

import java.io.IOException;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import org.apache.lucene.analysis.TokenStream;
import org.apache.lucene.analysis.standard.StandardAnalyzer;
import org.apache.lucene.analysis.tokenattributes.CharTermAttribute;
import org.apache.lucene.analysis.tokenattributes.OffsetAttribute;
import org.apache.lucene.analysis.tokenattributes.PayloadAttribute;
import org.apache.lucene.analysis.tokenattributes.PositionIncrementAttribute;
import org.apache.lucene.codecs.TermVectorsReader;
import org.apache.lucene.document.Document;
import org.apache.lucene.document.Field;
import org.apache.lucene.document.FieldType;
import org.apache.lucene.document.StringField;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.IOContext;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.Accountable;
import org.apache.lucene.util.Bits;
import org.apache.lucene.search.DocIdSetIterator;
import org.apache.lucene.util.BytesRef;

/** gen DIR : term vectors test indexes. dump DIR... / corrupt DIR... : what the original reader returns. */
public class GoldenVectors {
  static class Tok { String text; int inc, start, end; BytesRef payload; }

  static class Toks extends TokenStream {
    final List<Tok> toks; int i = 0;
    final CharTermAttribute term = addAttribute(CharTermAttribute.class);
    final PositionIncrementAttribute pos = addAttribute(PositionIncrementAttribute.class);
    final OffsetAttribute off = addAttribute(OffsetAttribute.class);
    final PayloadAttribute pay = addAttribute(PayloadAttribute.class);
    Toks(List<Tok> toks) { this.toks = toks; }
    @Override public boolean incrementToken() {
      if (i >= toks.size()) return false;
      clearAttributes();
      Tok t = toks.get(i++);
      term.append(t.text);
      pos.setPositionIncrement(t.inc);
      off.setOffset(t.start, t.end);
      pay.setPayload(t.payload);
      return true;
    }
    @Override public void reset() { i = 0; }
    @Override public void end() throws IOException {
      super.end();
      int e = toks.isEmpty() ? 0 : toks.get(toks.size() - 1).end;
      off.setOffset(e, e);
    }
  }

  static FieldType ft(boolean pos, boolean off, boolean pay) {
    FieldType f = new FieldType();
    f.setIndexOptions(IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS);
    f.setTokenized(true);
    f.setStoreTermVectors(true);
    f.setStoreTermVectorPositions(pos);
    f.setStoreTermVectorOffsets(off);
    f.setStoreTermVectorPayloads(pay);
    f.freeze();
    return f;
  }

  static List<Tok> tokens(Random r, String[] pool, boolean payloads) {
    int n = 1 + r.nextInt(r.nextInt(8) == 0 ? 150 : 30);
    List<Tok> out = new ArrayList<>();
    int offset = r.nextInt(5);
    for (int i = 0; i < n; i++) {
      Tok t = new Tok();
      t.text = pool[r.nextInt(r.nextInt(3) == 0 ? 10 : pool.length)];
      t.inc = i == 0 ? 1 + r.nextInt(3) : (r.nextInt(6) == 0 ? 1 + r.nextInt(4) : 1);
      t.start = offset;
      t.end = offset + t.text.length() + (r.nextInt(8) == 0 ? r.nextInt(4) : 0);
      offset = t.end + 1 + r.nextInt(3);
      if (payloads && r.nextInt(3) != 0) { byte[] b = new byte[1 + r.nextInt(6)]; r.nextBytes(b); t.payload = new BytesRef(b); }
      out.add(t);
    }
    return out;
  }

  static void genOne(String out, String name, int docs, boolean cfs, int[] commits) throws Exception {
    IndexWriterConfig c = new IndexWriterConfig(new StandardAnalyzer());
    c.setUseCompoundFile(cfs);
    c.setMergePolicy(NoMergePolicy.INSTANCE);
    Random r = new Random(9090 + docs);
    String[] pool = new String[300];
    for (int i = 0; i < pool.length; i++) {
      StringBuilder sb = new StringBuilder("w" + i);
      int extra = r.nextInt(7);
      if (i % 37 == 5) extra = 60;
      for (int k = 0; k < extra; k++) sb.append((char) ('a' + r.nextInt(26)));
      pool[i] = sb.toString();
    }
    FieldType plain = ft(false, false, false), fpos = ft(true, false, false), foff = ft(false, true, false), fposoff = ft(true, true, false), fall = ft(true, true, true), fpay = ft(true, false, true);
    FieldType[] types = {plain, fpos, foff, fposoff, fall, fpay};
    String[] names = {"tv_plain", "tv_pos", "tv_off", "tv_posoff", "tv_all", "tv_pay"};
    try (Directory dir = new NIOFSDirectory(Paths.get(out, name)); IndexWriter w = new IndexWriter(dir, c)) {
      int ci = 0;
      for (int i = 0; i < docs; i++) {
        Document d = new Document();
        int mode = r.nextInt(10);
        for (int f = 0; f < types.length; f++) {
          boolean present = mode == 0 ? false : mode < 4 ? (f == i % types.length) : r.nextInt(3) != 0;
          if (present) d.add(new Field(names[f], new Toks(tokens(r, pool, types[f].storeTermVectorPayloads())), types[f]));
        }
        if (r.nextInt(4) == 0) { // the same field twice
          d.add(new Field("tv_posoff", new Toks(tokens(r, pool, false)), fposoff));
        }
        d.add(new StringField("id", "id" + i, Field.Store.NO));
        w.addDocument(d);
        if (ci < commits.length && i == commits[ci]) { w.commit(); ci++; }
        if (i % 13 == 5) w.deleteDocuments(new Term("id", "id" + (i - 2)));
      }
      w.commit();
    }
  }

  static String ex(Throwable t) {
    while (t instanceof RuntimeException && t.getCause() instanceof IOException) t = t.getCause();
    return "EX:" + t.getClass().getSimpleName() + ":" + GoldenSegments.stripResource(t.getMessage());
  }

  static String hexOf(BytesRef b) { return GoldenPostings.h(b); }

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

  static void dumpPostings(PostingsEnum pe, GoldenPostings.Crc c, String prefix, boolean misuse) throws IOException {
    if (pe == null) { c.add(prefix + " postings=null"); return; }
    if (misuse) {
      try { pe.freq(); c.add(prefix + " freq-before ok"); } catch (Throwable x) { c.add(prefix + " freq-before " + ex(x)); }
      try { pe.nextPosition(); c.add(prefix + " pos-before ok"); } catch (Throwable x) { c.add(prefix + " pos-before " + ex(x)); }
    }
    int d = pe.nextDoc();
    c.add(prefix + " doc=" + d + " docID=" + pe.docID() + " cost=" + pe.cost());
    if (d == DocIdSetIterator.NO_MORE_DOCS) return;
    int freq = pe.freq();
    c.add(prefix + " freq=" + freq);
    if (misuse) {
      try { pe.startOffset(); c.add(prefix + " so-before ok"); } catch (Throwable x) { c.add(prefix + " so-before " + ex(x)); }
    }
    for (int i = 0; i < freq; i++) {
      try {
        int p = pe.nextPosition();
        c.add(prefix + " p" + i + "=" + p + " so=" + pe.startOffset() + " eo=" + pe.endOffset() + " pl=" + hexOf(pe.getPayload()));
      } catch (Throwable x) {
        // e.g. Lucene40: assertion when a field stores neither positions nor offsets' arrays
        if (System.getProperty("tv.trace") != null) System.err.println(prefix + " i=" + i + " freq=" + freq + " " + pe.getClass());
        c.add(prefix + " p" + i + " " + ex(x));
        break;
      }
    }
    if (misuse) {
      try { pe.nextPosition(); c.add(prefix + " pos-past ok"); } catch (Throwable x) { c.add(prefix + " pos-past " + ex(x)); }
    }
    c.add(prefix + " next=" + pe.nextDoc() + " docID=" + pe.docID());
    if (misuse) {
      try { pe.freq(); c.add(prefix + " freq-after ok"); } catch (Throwable x) { c.add(prefix + " freq-after " + ex(x)); }
    }
  }

  static String dumpDoc(TermVectorsReader r, int doc) throws IOException {
    GoldenPostings.Crc c = new GoldenPostings.Crc();
    Fields fs = r.get(doc);
    if (fs == null) return "null";
    c.add("size=" + fs.size());
    List<String> names = new ArrayList<>();
    for (String f : fs) names.add(f);
    c.add("names=" + names);
    c.add("missing=" + (fs.terms("nope") == null));
    int mode = 0;
    for (String f : names) {
      Terms t = fs.terms(f);
      if (t == null) { c.add(f + " terms=null"); continue; }
      c.add(f + " size=" + t.size() + " sumTTF=" + t.getSumTotalTermFreq() + " sumDF=" + t.getSumDocFreq() + " dc=" + t.getDocCount()
          + " freqs=" + t.hasFreqs() + " off=" + t.hasOffsets() + " pos=" + t.hasPositions() + " pay=" + t.hasPayloads());
      TermsEnum te = t.iterator();
      BytesRef b;
      List<BytesRef> terms = new ArrayList<>();
      PostingsEnum reuse = null;
      while ((b = te.next()) != null) {
        terms.add(BytesRef.deepCopyOf(b));
        c.add(f + " term=" + hexOf(b) + " df=" + te.docFreq() + " ttf=" + te.totalTermFreq());
        boolean misuse = (mode++ % 7) == 0;
        PostingsEnum pe = te.postings(null, reuse, PostingsEnum.ALL);
        dumpPostings(pe, c, f + " ALL", misuse);
        reuse = pe;
        pe = te.postings(null, null, PostingsEnum.FREQS);
        dumpPostings(pe, c, f + " FREQS", false);
        pe = te.postings(new Bits.MatchNoBits(1), null, PostingsEnum.ALL);
        c.add(f + " deleted: " + (pe == null ? "null" : "" + pe.nextDoc()));
        pe = te.postings(null, null, PostingsEnum.ALL | (1 << 14));
        c.add(f + " oldnull: " + (pe == null ? "null" : "enum"));
      }
      try { te.ord(); c.add(f + " ord ok"); } catch (Throwable x) { c.add(f + " ord " + ex(x)); }
      try { te.seekExact(0L); c.add(f + " seekExact ok"); } catch (Throwable x) { c.add(f + " seekExact " + ex(x)); }
      // seeks: ceil on every term and just-after, in a scrambled order
      te = t.iterator();
      for (int i = terms.size() - 1; i >= 0; i -= 2) {
        BytesRef x = terms.get(i);
        TermsEnum.SeekStatus st = te.seekCeil(x);
        c.add(f + " ceil " + hexOf(x) + " " + st + (st == TermsEnum.SeekStatus.END ? "" : " " + hexOf(te.term())));
        boolean ok = te.seekExact(x);
        c.add(f + " exact " + hexOf(x) + " " + ok);
        byte[] plus = new byte[x.length + 1];
        System.arraycopy(x.bytes, x.offset, plus, 0, x.length);
        st = te.seekCeil(new BytesRef(plus));
        c.add(f + " ceil+ " + st + (st == TermsEnum.SeekStatus.END ? "" : " " + hexOf(te.term())));
      }
    }
    return c.result();
  }

  static String dumpSegment(Directory dir, SegmentInfo si) throws Exception {
    Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
    try {
      FieldInfos fis = si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
      if (!fis.hasVectors()) return "{\"none\":true}";
      StringBuilder sb = new StringBuilder("{");
      try (TermVectorsReader r = si.getCodec().termVectorsFormat().vectorsReader(segDir, si, fis, IOContext.READ)) {
        r.checkIntegrity();
        sb.append("\"ram\":").append(r.ramBytesUsed()).append(",\"toString\":").append(GoldenSegments.js(r.toString()));
        sb.append(",\"children\":[");
        boolean f2 = true;
        for (Accountable a : r.getChildResources()) { if (!f2) sb.append(','); f2 = false; sb.append(GoldenSegments.js(tree(a, 3))); }
        sb.append("],\"docs\":[");
        GoldenPostings.Crc all = new GoldenPostings.Crc();
        for (int d = 0; d < si.maxDoc(); d++) {
          String dd = dumpDoc(r, d);
          all.add(d + " " + dd);
          if (d < 12) { if (d > 0) sb.append(','); sb.append(GoldenSegments.js(dd)); }
        }
        sb.append("],\"all\":\"").append(all.result()).append('"');
        // a clone and the merge instance see the same thing (in a different access order)
        TermVectorsReader cl = r.clone();
        GoldenPostings.Crc c2 = new GoldenPostings.Crc();
        for (int d = si.maxDoc() - 1; d >= 0; d--) c2.add(d + " " + dumpDoc(cl, d));
        cl.close();
        sb.append(",\"clone\":\"").append(c2.result()).append('"');
        TermVectorsReader mi = r.getMergeInstance();
        sb.append(",\"mergeSame\":").append(mi == r);
        sb.append(",\"ram2\":").append(r.ramBytesUsed());
        sb.append(",\"outOfRange\":");
        try { r.get(si.maxDoc() + 5); sb.append("\"ok\""); } catch (Throwable x) { sb.append(GoldenSegments.js(ex(x))); }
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
      sb.append(dumpSegment(dir, si));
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
          if (!fis.hasVectors()) continue;
          try (TermVectorsReader r = si.getCodec().termVectorsFormat().vectorsReader(segDir, si, fis, IOContext.READ)) {
            if (check) r.checkIntegrity();
            else for (int d = 0; d < si.maxDoc(); d++) acc.add(d + " " + dumpDoc(r, d));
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
        if (!(n.endsWith(".tvd") || n.endsWith(".tvx") || n.endsWith(".tvf") || n.endsWith(".cfs") || n.endsWith(".cfe"))) continue;
        if (!n.startsWith("_0")) continue;
        long len = src.resolve(n).toFile().length();
        java.util.LinkedHashSet<String> muts = new java.util.LinkedHashSet<>();
        for (long off : new long[] {0, 3, 4, 8, 13, 20, 24, 30, 33, 40, 50, 60, 70, 100, 300, len / 9, len / 7, len / 5, len / 3, len / 2, 2 * len / 3, len - 100, len - 40, len - 17, len - 9, len - 1}) if (off >= 0 && off < len) muts.add("x" + off);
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
      genOne(args[1], "tv-cfs", 700, true, new int[] {299});
      genOne(args[1], "tv-nocfs", 300, false, new int[] {149});
      return;
    }
    if (args[0].equals("corrupt")) { corrupt(args); return; }
    StringBuilder sb = new StringBuilder("{");
    for (int i = 1; i < args.length; i++) {
      Path p = Paths.get(args[i]);
      if (i > 1) sb.append(',');
      sb.append(GoldenSegments.js(p.getFileName().toString())).append(':');
      try (Directory dir = new NIOFSDirectory(p)) { sb.append(dumpIndex(dir)); }
      catch (Throwable t) { if (System.getProperty("tv.trace") != null) t.printStackTrace(); sb.append("{\"error\":").append(GoldenSegments.js(t.getClass().getSimpleName() + ":" + t.getMessage())).append('}'); }
    }
    System.out.println(sb.append('}'));
  }
}
