package org.apache.lucene.index;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.zip.CRC32;

import org.apache.lucene.analysis.TokenStream;
import org.apache.lucene.analysis.tokenattributes.CharTermAttribute;
import org.apache.lucene.analysis.tokenattributes.OffsetAttribute;
import org.apache.lucene.analysis.tokenattributes.PayloadAttribute;
import org.apache.lucene.analysis.tokenattributes.PositionIncrementAttribute;
import org.apache.lucene.analysis.standard.StandardAnalyzer;
import org.apache.lucene.codecs.FieldsProducer;
import org.apache.lucene.document.Document;
import org.apache.lucene.document.Field;
import org.apache.lucene.document.FieldType;
import org.apache.lucene.document.StringField;
import org.apache.lucene.search.DocIdSetIterator;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.IOContext;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.Bits;
import org.apache.lucene.util.BytesRef;

/**
 * gen DIR : writes the postings test indexes. dump DIR... : what the ORIGINAL postings reader returns (terms, stats,
 * postings with every flag, seeks, advance, term states) for every segment of every index, as one JSON object.
 */
public class GoldenPostings {
  // ---------------------------------------------------------------- generation
  static class Tok {
    String text; int posInc; int start; int end; byte[] payload;
  }

  static class ListTokenStream extends TokenStream {
    final List<Tok> toks;
    int i = 0;
    final CharTermAttribute term = addAttribute(CharTermAttribute.class);
    final PositionIncrementAttribute pos = addAttribute(PositionIncrementAttribute.class);
    final OffsetAttribute off = addAttribute(OffsetAttribute.class);
    final PayloadAttribute pay = addAttribute(PayloadAttribute.class);
    ListTokenStream(List<Tok> toks) { this.toks = toks; }
    @Override public boolean incrementToken() {
      if (i >= toks.size()) return false;
      clearAttributes();
      Tok t = toks.get(i++);
      term.append(t.text);
      pos.setPositionIncrement(t.posInc);
      off.setOffset(t.start, t.end);
      if (t.payload != null) pay.setPayload(new BytesRef(t.payload));
      return true;
    }
    @Override public void reset() { i = 0; }
  }

  static String termName(int id) { return String.format("t%05d", id); }

  static List<Tok> tokens(Random r, int docId, boolean payloads, boolean common) {
    List<Tok> out = new ArrayList<>();
    int n = 3 + r.nextInt(40);
    int offset = 0;
    boolean first = true;
    int lastPayLen = -1;
    for (int k = 0; k < n; k++) {
      Tok t = new Tok();
      double x = r.nextDouble();
      int id = (int) (6000 * x * x * x);
      t.text = termName(id);
      t.posInc = first ? 1 + r.nextInt(3) : (r.nextInt(8) == 0 ? 2 + r.nextInt(3) : 1);
      first = false;
      t.start = offset + r.nextInt(3);
      t.end = t.start + 1 + r.nextInt(9);
      offset = t.end + 1;
      if (payloads && r.nextInt(3) == 0) {
        int len = r.nextInt(4) == 0 ? lastPayLen : 1 + r.nextInt(6);
        if (len < 1) len = 2;
        lastPayLen = len;
        t.payload = new byte[len];
        r.nextBytes(t.payload);
      }
      out.add(t);
    }
    if (common) {
      int c = 1 + r.nextInt(3);
      for (int k = 0; k < c; k++) {
        Tok t = new Tok();
        t.text = "common";
        t.posInc = 1 + r.nextInt(2);
        t.start = offset; t.end = offset + 6; offset += 7;
        if (payloads && r.nextBoolean()) { t.payload = new byte[] {(byte) k, 7}; }
        out.add(t);
      }
    }
    if (docId % 5 == 0) { // singleton terms
      Tok t = new Tok();
      t.text = "single" + docId;
      t.posInc = 1; t.start = offset; t.end = offset + 3;
      out.add(t);
    }
    return out;
  }

  static FieldType ft(IndexOptions io) {
    FieldType f = new FieldType();
    f.setIndexOptions(io);
    f.setTokenized(true);
    f.setOmitNorms(true);
    f.freeze();
    return f;
  }

  static void genOne(String out, String name, int docs, boolean cfs, int[] commits) throws Exception {
    IndexWriterConfig c = new IndexWriterConfig(new StandardAnalyzer());
    c.setUseCompoundFile(cfs);
    c.setMergePolicy(NoMergePolicy.INSTANCE);
    c.setOpenMode(IndexWriterConfig.OpenMode.CREATE);
    FieldType fDocs = ft(IndexOptions.DOCS), fFreqs = ft(IndexOptions.DOCS_AND_FREQS), fPos = ft(IndexOptions.DOCS_AND_FREQS_AND_POSITIONS),
      fOff = ft(IndexOptions.DOCS_AND_FREQS_AND_POSITIONS_AND_OFFSETS);
    Random r = new Random(4242 + docs);
    try (Directory dir = new NIOFSDirectory(Paths.get(out, name)); IndexWriter w = new IndexWriter(dir, c)) {
      int ci = 0;
      for (int i = 0; i < docs; i++) {
        Document d = new Document();
        d.add(new Field("f_docs", new ListTokenStream(tokens(r, i, false, i % 2 == 0)), fDocs));
        d.add(new Field("f_freqs", new ListTokenStream(tokens(r, i, false, true)), fFreqs));
        d.add(new Field("f_pos", new ListTokenStream(tokens(r, i, false, true)), fPos));
        if (i % 3 != 1) d.add(new Field("f_off", new ListTokenStream(tokens(r, i, false, true)), fOff));
        if (i % 4 != 2) d.add(new Field("f_pay", new ListTokenStream(tokens(r, i, true, true)), fOff));
        d.add(new StringField("id", "id" + i, Field.Store.NO));
        d.add(new StringField("grp", "g" + (i % 7), Field.Store.NO));
        w.addDocument(d);
        if (ci < commits.length && i == commits[ci]) { w.commit(); ci++; }
        if (i % 11 == 3 && i > 5) w.deleteDocuments(new Term("id", "id" + (i - 3)));
      }
      w.commit();
    }
  }

  // ---------------------------------------------------------------- dump
  static String hex(byte[] b, int off, int len) {
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < len; i++) sb.append(String.format("%02x", b[off + i] & 0xff));
    return sb.toString();
  }

  static String h(BytesRef b) { return b == null ? "null" : hex(b.bytes, b.offset, b.length); }

  static class Crc {
    final CRC32 crc = new CRC32();
    long n = 0;
    void add(String s) { crc.update(s.getBytes(StandardCharsets.UTF_8)); crc.update(10); n++; }
    String result() { return n + ":" + crc.getValue(); }
  }

  static final int[] FLAGS = {PostingsEnum.NONE, PostingsEnum.FREQS, PostingsEnum.POSITIONS, PostingsEnum.OFFSETS, PostingsEnum.PAYLOADS, PostingsEnum.ALL};
  static final String[] FLAG_NAMES = {"NONE", "FREQS", "POSITIONS", "OFFSETS", "PAYLOADS", "ALL"};

  static void drain(PostingsEnum pe, int flags, Crc crc, boolean positions, int maxDocs) throws Exception {
    int d;
    int count = 0;
    StringBuilder sb = new StringBuilder();
    while ((d = pe.nextDoc()) != DocIdSetIterator.NO_MORE_DOCS) {
      sb.setLength(0);
      sb.append(d);
      if (PostingsEnum.featureRequested(flags, PostingsEnum.FREQS)) {
        int freq = pe.freq();
        sb.append(" f").append(freq);
        if (positions) {
          for (int k = 0; k < freq; k++) {
            sb.append(" p").append(pe.nextPosition());
            if (PostingsEnum.featureRequested(flags, PostingsEnum.OFFSETS)) sb.append(" o").append(pe.startOffset()).append('-').append(pe.endOffset());
            if (PostingsEnum.featureRequested(flags, PostingsEnum.PAYLOADS)) { BytesRef p = pe.getPayload(); sb.append(" y").append(p == null ? "-" : h(p)); }
          }
        }
      }
      crc.add(sb.toString());
      if (++count >= maxDocs) break;
    }
    crc.add("end " + pe.docID());
  }

  static String dumpField(Terms terms, Bits live, String field) throws Exception {
    StringBuilder sb = new StringBuilder("{");
    sb.append("\"size\":").append(terms.size()).append(",\"sumDocFreq\":").append(terms.getSumDocFreq()).append(",\"sumTTF\":").append(terms.getSumTotalTermFreq())
      .append(",\"docCount\":").append(terms.getDocCount()).append(",\"hasFreqs\":").append(terms.hasFreqs()).append(",\"hasOffsets\":").append(terms.hasOffsets())
      .append(",\"hasPositions\":").append(terms.hasPositions()).append(",\"hasPayloads\":").append(terms.hasPayloads())
      .append(",\"min\":\"").append(h(terms.getMin())).append("\",\"max\":\"").append(h(terms.getMax())).append("\"");
    boolean single = org.apache.lucene.codecs.blocktree.GoldenBT.isBlockTree(terms);
    if (single) {
      sb.append(",\"ram\":").append(org.apache.lucene.codecs.blocktree.GoldenBT.ram(terms));
      sb.append(",\"toString\":").append(GoldenSegments.js(terms.toString()));
      sb.append(",\"stats\":").append(GoldenSegments.js(org.apache.lucene.codecs.blocktree.GoldenBT.stats(terms)));
    }

    // enumerate every term
    TermsEnum te = terms.iterator();
    Crc termCrc = new Crc();
    Crc[] flagCrc = new Crc[FLAGS.length];
    for (int i = 0; i < flagCrc.length; i++) flagCrc[i] = new Crc();
    Crc liveCrc = new Crc();
    Crc wrapCrc = new Crc();
    Crc advCrc = new Crc();
    List<String> samples = new ArrayList<>();
    List<BytesRef> all = new ArrayList<>();
    PostingsEnum[] reuse = new PostingsEnum[FLAGS.length];
    PostingsEnum liveReuse = null;
    BytesRef t;
    int idx = 0;
    while ((t = te.next()) != null) {
      BytesRef copy = BytesRef.deepCopyOf(t);
      all.add(copy);
      termCrc.add(h(t) + " " + te.docFreq() + " " + te.totalTermFreq());
      for (int f = 0; f < FLAGS.length; f++) {
        PostingsEnum pe = te.postings(null, reuse[f], FLAGS[f]);
        reuse[f] = pe;
        boolean pos = terms.hasPositions() && PostingsEnum.featureRequested(FLAGS[f], PostingsEnum.POSITIONS);
        Crc c = new Crc();
        drain(pe, FLAGS[f], c, pos, Integer.MAX_VALUE);
        flagCrc[f].add(h(t) + " " + c.result());
        if (idx % 61 == 0 && f == FLAGS.length - 1) samples.add(h(t) + ":" + te.docFreq() + ":" + te.totalTermFreq() + ":" + c.result());
      }
      if (live != null) {
        liveReuse = te.postings(live, liveReuse, PostingsEnum.ALL);
        Crc c = new Crc();
        drain(liveReuse, PostingsEnum.ALL, c, terms.hasPositions(), Integer.MAX_VALUE);
        liveCrc.add(h(t) + " " + c.result());
      }
      if (live != null && !single) {
        final Bits lv = live;
        Bits wrapped = new Bits() { public boolean get(int i) { return lv.get(i); } public int length() { return lv.length(); } };
        PostingsEnum we = te.postings(wrapped, null, PostingsEnum.ALL);
        Crc c = new Crc();
        drain(we, PostingsEnum.ALL, c, terms.hasPositions(), Integer.MAX_VALUE);
        wrapCrc.add(h(t) + " " + c.result());
      }
      // 2-arg style (default flags) too
      PostingsEnum def = te.postings(null, null);
      Crc c2 = new Crc();
      drain(def, PostingsEnum.FREQS, c2, false, Integer.MAX_VALUE);
      liveCrc.add("def " + c2.result());
      idx++;
    }
    sb.append(",\"terms\":\"").append(termCrc.result()).append("\"");
    sb.append(",\"flags\":{");
    for (int f = 0; f < FLAGS.length; f++) sb.append(f > 0 ? "," : "").append('"').append(FLAG_NAMES[f]).append("\":\"").append(flagCrc[f].result()).append('"');
    sb.append("},\"live\":\"").append(liveCrc.result()).append("\"");
    if (!single) sb.append(",\"liveWrapped\":\"").append(wrapCrc.result()).append("\"");
    sb.append(",\"samples\":[");
    for (int i = 0; i < samples.size(); i++) sb.append(i > 0 ? "," : "").append(GoldenSegments.js(samples.get(i)));
    sb.append("]");

    // advance on every term with docFreq > 1: several target strides, with and without positions
    te = terms.iterator();
    int ti = 0;
    for (BytesRef term : all) {
      if (!te.seekExact(term)) throw new IllegalStateException("seekExact failed for " + h(term));
      int df = te.docFreq();
      if (df > 1 && (df > 100 || ti % 9 == 0)) {
        for (int stride : new int[] {1, 7, 130, 400}) {
          for (int mode = 0; mode < 3; mode++) {
            int flags = mode == 0 ? PostingsEnum.FREQS : mode == 1 ? PostingsEnum.POSITIONS : PostingsEnum.ALL;
            PostingsEnum pe = te.postings(mode == 2 ? live : null, null, flags);
            Crc c = new Crc();
            int target = 0;
            int d;
            int steps = 0;
            while (steps++ < 80) {
              target += stride;
              d = pe.advance(target);
              StringBuilder s = new StringBuilder("a" + target + "=" + d);
              if (d == DocIdSetIterator.NO_MORE_DOCS) { c.add(s.toString()); break; }
              if (mode > 0 && terms.hasPositions()) {
                int fr = pe.freq();
                s.append(" f").append(fr);
                int upto = (d % 3 == 0) ? fr : Math.min(fr, 1 + d % 2); // sometimes only read some positions
                for (int k = 0; k < upto; k++) {
                  s.append(" p").append(pe.nextPosition());
                  if (mode == 2) { s.append(" o").append(pe.startOffset()).append('-').append(pe.endOffset()); BytesRef p = pe.getPayload(); s.append(" y").append(p == null ? "-" : h(p)); }
                }
              } else if (mode == 0) {
                s.append(" f").append(pe.freq());
              }
              c.add(s.toString());
              target = d;
              if (steps % 5 == 0) { // interleave nextDoc
                d = pe.nextDoc();
                c.add("n=" + d);
                if (d == DocIdSetIterator.NO_MORE_DOCS) break;
                target = d;
              }
            }
            advCrc.add(h(term) + " s" + stride + " m" + mode + " " + c.result());
          }
        }
      }
      ti++;
    }
    sb.append(",\"advance\":\"").append(advCrc.result()).append("\"");

    // seeks
    te = terms.iterator();
    Crc seekCrc = new Crc();
    Random r = new Random(99);
    List<BytesRef> targets = new ArrayList<>();
    for (int i = 0; i < all.size(); i += Math.max(1, all.size() / 400)) {
      BytesRef b = all.get(i);
      targets.add(b);
      BytesRef plus = BytesRef.deepCopyOf(b);
      plus.bytes = java.util.Arrays.copyOf(plus.bytes, plus.length + 1);
      plus.length++;
      targets.add(plus);
      if (b.length > 1) targets.add(new BytesRef(java.util.Arrays.copyOf(java.util.Arrays.copyOfRange(b.bytes, b.offset, b.offset + b.length), b.length - 1)));
      BytesRef minus = BytesRef.deepCopyOf(b);
      if (minus.bytes[minus.offset + minus.length - 1] > 0) { minus.bytes[minus.offset + minus.length - 1]--; targets.add(minus); }
    }
    targets.add(new BytesRef(""));
    targets.add(new BytesRef(new byte[] {(byte) 0xff, (byte) 0xff}));
    targets.add(new BytesRef("common"));
    targets.add(new BytesRef("single"));
    targets.add(new BytesRef("zzzz"));
    // shuffle for a mix of forward/backward seeks
    java.util.Collections.shuffle(targets, r);
    for (int i = 0; i < targets.size(); i++) {
      BytesRef target = targets.get(i);
      String res;
      if (i % 3 == 0) {
        boolean found = te.seekExact(target);
        res = "E " + h(target) + " " + found;
        if (found) res += " " + te.docFreq();
      } else {
        TermsEnum.SeekStatus st = te.seekCeil(target);
        res = "C " + h(target) + " " + st;
        if (st != TermsEnum.SeekStatus.END) {
          res += " " + h(te.term()) + " " + te.docFreq();
          if (i % 2 == 0) { BytesRef nx = te.next(); res += " next=" + h(nx); }
        }
      }
      if (System.getProperty("seeklog") != null) System.err.println(field + " " + res);
      seekCrc.add(res);
    }
    sb.append(",\"seeks\":\"").append(seekCrc.result()).append("\"");

    // term states
    if (!single) return sb.append('}').toString();
    Crc tsCrc = new Crc();
    TermsEnum te2 = terms.iterator();
    for (int i = 0; i < all.size(); i += Math.max(1, all.size() / 150)) {
      te.seekExact(all.get(i));
      TermState st = te.termState();
      te2.seekExact(all.get(i), st);
      PostingsEnum pe = te2.postings(null, null, PostingsEnum.ALL);
      Crc c = new Crc();
      drain(pe, PostingsEnum.ALL, c, terms.hasPositions(), 50);
      tsCrc.add(h(all.get(i)) + " " + st + " " + te2.docFreq() + " " + c.result());
      // next() after seekExact(term, state) must work
      BytesRef nx = te2.next();
      tsCrc.add("next " + h(nx));
    }
    sb.append(",\"termStates\":\"").append(tsCrc.result()).append("\"");
    return sb.append('}').toString();
  }

  static String dumpIndex(Directory dir) throws Exception {
    SegmentInfos sis = SegmentInfos.readLatestCommit(dir);
    StringBuilder sb = new StringBuilder("{");
    for (int s = 0; s < sis.size(); s++) {
      SegmentCommitInfo sci = sis.info(s);
      SegmentInfo si = sci.info;
      if (s > 0) sb.append(',');
      sb.append(GoldenSegments.js(si.name)).append(":{");
      Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
      try {
        FieldInfos fis = si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
        Bits live = sci.hasDeletions() ? si.getCodec().liveDocsFormat().readLiveDocs(dir, sci, IOContext.READ) : null;
        try (FieldsProducer fp = si.getCodec().postingsFormat().fieldsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ))) {
          fp.checkIntegrity();
          sb.append("\"producer\":").append(GoldenSegments.js(fp.toString()));
          sb.append(",\"ram\":").append(fp.ramBytesUsed());
          sb.append(",\"size\":").append(fp.size());
          sb.append(",\"children\":").append(org.apache.lucene.util.Accountables.toString(fp).length());
          sb.append(",\"fields\":{");
          boolean first = true;
          for (String field : fp) {
            if (!first) sb.append(',');
            first = false;
            sb.append(GoldenSegments.js(field)).append(':').append(dumpField(fp.terms(field), live, field));
          }
          sb.append("},\"missing\":").append(fp.terms("nonexistent") == null);
          try (FieldsProducer mi = fp.getMergeInstance()) {
            sb.append(",\"mergeFields\":").append(mi.size());
          }
        }
      } finally {
        if (si.getUseCompoundFile()) segDir.close();
      }
      sb.append('}');
    }
    return sb.append('}').toString();
  }

  /** Opens the postings of every segment and reads every term and posting (check=false) or only checks integrity. */
  static String touch(Directory dir, boolean check) {
    try {
      SegmentInfos sis = SegmentInfos.readLatestCommit(dir);
      Crc acc = new Crc();
      for (int s = 0; s < sis.size(); s++) {
        SegmentInfo si = sis.info(s).info;
        Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
        try {
          FieldInfos fis = si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
          try (FieldsProducer fp = si.getCodec().postingsFormat().fieldsProducer(new SegmentReadState(segDir, si, fis, IOContext.READ))) {
            if (check) {
              fp.checkIntegrity();
            } else {
              for (String field : fp) {
                Terms terms = fp.terms(field);
                acc.add(field + " " + terms.size() + " " + terms.getSumDocFreq() + " " + h(terms.getMin()) + " " + h(terms.getMax()));
                TermsEnum te = terms.iterator();
                PostingsEnum reuse = null;
                BytesRef t;
                while ((t = te.next()) != null) {
                  reuse = te.postings(null, reuse, PostingsEnum.ALL);
                  Crc c = new Crc();
                  drain(reuse, PostingsEnum.ALL, c, terms.hasPositions(), Integer.MAX_VALUE);
                  acc.add(h(t) + " " + te.docFreq() + " " + c.result());
                }
              }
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

  /** corrupt DIR... : flips bytes / truncates the postings files (.tim .tip .doc .pos .pay, or .cfs) and prints the outcomes. */
  static void corrupt(String[] args) throws Exception {
    Path tmp = java.nio.file.Files.createTempDirectory("goldencorrupt");
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    for (int a = 1; a < args.length; a++) {
      Path src = Paths.get(args[a]);
      List<String> names = new ArrayList<>();
      try (java.nio.file.DirectoryStream<Path> ds = java.nio.file.Files.newDirectoryStream(src)) {
        for (Path p : ds) names.add(p.getFileName().toString());
      }
      java.util.Collections.sort(names);
      for (String n : names) {
        if (!(n.endsWith(".tim") || n.endsWith(".tip") || n.endsWith(".doc") || n.endsWith(".pos") || n.endsWith(".pay") || n.endsWith(".frq") || n.endsWith(".prx") || n.endsWith(".cfs"))) continue;
        if (!n.startsWith("_0")) continue; // keep the number of cases reasonable
        long len = src.resolve(n).toFile().length();
        List<String> muts = new ArrayList<>();
        for (long off : new long[] {0, 3, 4, 8, 13, 20, 24, 30, 33, 40, 60, 100, 300, len / 5, len / 3, len / 2, 2 * len / 3, len - 40, len - 17, len - 9, len - 1}) {
          if (off >= 0 && off < len) muts.add("x" + off);
        }
        for (long cut : new long[] {len - 1, len - 16, len - 17, len - 100, len / 2, 100, 40, 20, 0}) if (cut >= 0 && cut < len) muts.add("t" + cut);
        for (String m : new java.util.LinkedHashSet<>(muts)) {
          Path d = tmp.resolve("w");
          if (java.nio.file.Files.exists(d)) {
            try (java.nio.file.DirectoryStream<Path> ds = java.nio.file.Files.newDirectoryStream(d)) {
              for (Path p : ds) java.nio.file.Files.delete(p);
            }
          }
          GoldenSegments.copyDir(src, d);
          Path f = d.resolve(n);
          byte[] data = java.nio.file.Files.readAllBytes(f);
          int v = Integer.parseInt(m.substring(1));
          if (m.charAt(0) == 'x') data[v] ^= 0x55;
          else data = java.util.Arrays.copyOf(data, v);
          java.nio.file.Files.write(f, data);
          String read, check;
          try (Directory dir = new NIOFSDirectory(d)) {
            read = touch(dir, false);
            check = touch(dir, true);
          }
          if (!first) sb.append(',');
          first = false;
          sb.append(GoldenSegments.js(src.getFileName() + "/" + n + "/" + m)).append(':').append(GoldenSegments.js(read + " || " + check));
        }
      }
    }
    System.out.println(sb.append('}'));
  }

  public static void main(String[] args) throws Exception {
    if (args[0].equals("corrupt")) {
      corrupt(args);
      return;
    }
    if (args[0].equals("gen")) {
      genOne(args[1], "postings-cfs", 2600, true, new int[] {999, 1999});
      genOne(args[1], "postings-nocfs", 400, false, new int[] {149});
      return;
    }
    StringBuilder sb = new StringBuilder("{");
    for (int i = 1; i < args.length; i++) {
      Path p = Paths.get(args[i]);
      if (i > 1) sb.append(',');
      sb.append(GoldenSegments.js(p.getFileName().toString())).append(':');
      try (Directory dir = new NIOFSDirectory(p)) {
        sb.append(dumpIndex(dir));
      } catch (Throwable t) {
        sb.append("{\"error\":").append(GoldenSegments.js(t.getClass().getSimpleName() + ":" + t.getMessage())).append('}');
      }
    }
    System.out.println(sb.append('}'));
  }
}
