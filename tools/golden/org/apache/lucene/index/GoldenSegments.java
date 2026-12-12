package org.apache.lucene.index;

import java.io.File;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.zip.CRC32;

import org.apache.lucene.analysis.standard.StandardAnalyzer;
import org.apache.lucene.codecs.Codec;
import org.apache.lucene.document.*;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.store.IOContext;
import org.apache.lucene.util.Bits;
import org.apache.lucene.util.BytesRef;

/**
 * Two modes, using the ORIGINAL Lucene 5.2.1:
 *  gen  OUTDIR            : writes small indexes (cfs / non-cfs / deletes / dv updates / several commits / empty) under OUTDIR
 *  dump DIR [DIR...]      : prints one JSON document describing, for every index directory, what SegmentInfos, SegmentInfo,
 *                           SegmentCommitInfo, FieldInfos, compound files and live docs read from it.
 */
public class GoldenSegments {
  static String js(String s) {
    StringBuilder o = new StringBuilder("\"");
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '"') o.append("\\\"");
      else if (c == '\\') o.append("\\\\");
      else if (c < 0x20 || c > 0x7e) o.append(String.format("\\u%04x", (int) c));
      else o.append(c);
    }
    return o.append('"').toString();
  }

  static String hex(byte[] b) {
    if (b == null) return "null";
    StringBuilder sb = new StringBuilder("\"");
    for (byte x : b) sb.append(String.format("%02x", x & 0xff));
    return sb.append('"').toString();
  }

  static String strs(Iterable<String> it) {
    List<String> l = new ArrayList<>();
    for (String s : it) l.add(s);
    Collections.sort(l);
    StringBuilder sb = new StringBuilder("[");
    for (int i = 0; i < l.size(); i++) {
      if (i > 0) sb.append(',');
      sb.append(js(l.get(i)));
    }
    return sb.append(']').toString();
  }

  static String map(Map<String, String> m) {
    StringBuilder sb = new StringBuilder("{");
    boolean first = true;
    for (Map.Entry<String, String> e : new TreeMap<>(m).entrySet()) {
      if (!first) sb.append(',');
      first = false;
      sb.append(js(e.getKey())).append(':').append(js(e.getValue()));
    }
    return sb.append('}').toString();
  }

  static String dumpIndex(Directory dir) throws Exception {
    SegmentInfos sis = SegmentInfos.readLatestCommit(dir);
    StringBuilder sb = new StringBuilder("{");
    sb.append("\"file\":").append(js(sis.getSegmentsFileName()));
    sb.append(",\"gen\":").append(sis.getGeneration());
    sb.append(",\"lastGen\":").append(sis.getLastGeneration());
    sb.append(",\"version\":").append(sis.getVersion());
    sb.append(",\"counter\":").append(sis.counter);
    sb.append(",\"id\":").append(hex(sis.getId()));
    sb.append(",\"userData\":").append(map(sis.getUserData()));
    sb.append(",\"toString\":").append(js(sis.toString()));
    sb.append(",\"totalMaxDoc\":").append(sis.totalMaxDoc());
    sb.append(",\"lastCommitGen\":").append(SegmentInfos.getLastCommitGeneration(dir));
    sb.append(",\"files\":").append(strs(sis.files(true)));
    sb.append(",\"segments\":[");
    for (int i = 0; i < sis.size(); i++) {
      SegmentCommitInfo sci = sis.info(i);
      SegmentInfo si = sci.info;
      if (i > 0) sb.append(',');
      sb.append("{\"name\":").append(js(si.name));
      sb.append(",\"codec\":").append(js(si.getCodec().getName()));
      sb.append(",\"ver\":").append(js(si.getVersion().toString()));
      sb.append(",\"maxDoc\":").append(si.maxDoc());
      sb.append(",\"cfs\":").append(si.getUseCompoundFile());
      sb.append(",\"delCount\":").append(sci.getDelCount());
      sb.append(",\"delGen\":").append(sci.getDelGen());
      sb.append(",\"nextDelGen\":").append(sci.getNextDelGen());
      sb.append(",\"fiGen\":").append(sci.getFieldInfosGen());
      sb.append(",\"nextFiGen\":").append(sci.getNextFieldInfosGen());
      sb.append(",\"dvGen\":").append(sci.getDocValuesGen());
      sb.append(",\"nextDvGen\":").append(sci.getNextDocValuesGen());
      sb.append(",\"id\":").append(hex(si.getId()));
      sb.append(",\"siFiles\":").append(strs(si.files()));
      sb.append(",\"diag\":").append(map(si.getDiagnostics()));
      sb.append(",\"attrs\":").append(map(si.getAttributes()));
      sb.append(",\"fiFiles\":").append(strs(sci.getFieldInfosFiles()));
      sb.append(",\"dvFiles\":{");
      boolean first = true;
      for (Map.Entry<Integer, Set<String>> e : new TreeMap<>(sci.getDocValuesUpdatesFiles()).entrySet()) {
        if (!first) sb.append(',');
        first = false;
        sb.append('"').append(e.getKey()).append("\":").append(strs(e.getValue()));
      }
      sb.append('}');
      sb.append(",\"sciFiles\":").append(strs(sci.files()));
      sb.append(",\"sciToString\":").append(js(sci.toString()));
      sb.append(",\"sciToString3\":").append(js(sci.toString(3)));
      sb.append(",\"siToString\":").append(js(si.toString(2)));
      sb.append(",\"sizeInBytes\":").append(sci.sizeInBytes());
      Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
      try {
        if (si.getUseCompoundFile()) {
          sb.append(",\"cfs_list\":[");
          String[] names = segDir.listAll();
          Arrays.sort(names);
          for (int j = 0; j < names.length; j++) {
            if (j > 0) sb.append(',');
            sb.append('[').append(js(names[j])).append(',').append(segDir.fileLength(names[j])).append(']');
          }
          sb.append(']');
        }
        // fields (like SegmentReader.readFieldInfos)
        FieldInfos fis;
        if (sci.hasFieldUpdates()) {
          fis = si.getCodec().fieldInfosFormat().read(si.dir, si, Long.toString(sci.getFieldInfosGen(), Character.MAX_RADIX), IOContext.READONCE);
        } else {
          fis = si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
        }
        sb.append(",\"fields\":[");
        int k = 0;
        for (FieldInfo f : fis) {
          if (k++ > 0) sb.append(',');
          sb.append(js(f.name + "#" + f.number + " tv=" + f.hasVectors() + " on=" + f.omitsNorms() + " hn=" + f.hasNorms() + " sp=" + f.hasPayloads()
              + " io=" + f.getIndexOptions() + " dv=" + f.getDocValuesType() + " gen=" + f.getDocValuesGen() + " attrs=" + new TreeMap<>(f.attributes())));
        }
        sb.append(']');
        sb.append(",\"fisFlags\":").append(js(fis.size() + " " + fis.hasFreq() + " " + fis.hasProx() + " " + fis.hasPayloads() + " " + fis.hasOffsets() + " " + fis.hasVectors() + " " + fis.hasNorms() + " " + fis.hasDocValues()));
      } finally {
        if (si.getUseCompoundFile()) segDir.close();
      }
      if (sci.hasDeletions()) {
        Bits live = si.getCodec().liveDocsFormat().readLiveDocs(dir, sci, IOContext.READONCE);
        CRC32 crc = new CRC32();
        int card = 0;
        for (int d = 0; d < live.length(); d++) {
          if (live.get(d)) {
            card++;
            crc.update(1);
          } else crc.update(0);
        }
        sb.append(",\"live\":").append(js(live.length() + ":" + card + ":" + crc.getValue()));
      }
      sb.append('}');
    }
    sb.append("]}");
    return sb.toString();
  }

  static Document doc(int i) {
    Document d = new Document();
    d.add(new StringField("id", "doc" + i, Field.Store.YES));
    d.add(new TextField("body", "the quick brown fox number " + i + " jumps over the lazy dog " + (i % 3 == 0 ? "three" : "other"), Field.Store.YES));
    d.add(new StoredField("stored", "s" + i));
    FieldType ft = new FieldType(TextField.TYPE_NOT_STORED);
    ft.setStoreTermVectors(true);
    ft.setStoreTermVectorPositions(true);
    ft.setStoreTermVectorOffsets(true);
    ft.setOmitNorms(true);
    ft.freeze();
    d.add(new Field("tv", "vector text " + i, ft));
    d.add(new NumericDocValuesField("num", i * 7L));
    d.add(new BinaryDocValuesField("bin", new BytesRef("b" + i)));
    d.add(new SortedDocValuesField("sorted", new BytesRef("v" + (i % 4))));
    d.add(new SortedSetDocValuesField("sset", new BytesRef("a" + (i % 2))));
    d.add(new SortedSetDocValuesField("sset", new BytesRef("b" + (i % 5))));
    d.add(new SortedNumericDocValuesField("snum", i));
    d.add(new SortedNumericDocValuesField("snum", -i));
    d.add(new IntField("int", i, Field.Store.NO));
    d.add(new LongField("long", i * 1000L, Field.Store.YES));
    d.add(new FloatField("float", i / 3f, Field.Store.NO));
    FieldType dof = new FieldType();
    dof.setIndexOptions(IndexOptions.DOCS);
    dof.setTokenized(false);
    dof.freeze();
    d.add(new Field("docsonly", "k" + (i % 3), dof));
    return d;
  }

  static IndexWriterConfig cfg(boolean cfs, boolean noMerge) {
    IndexWriterConfig c = new IndexWriterConfig(new StandardAnalyzer());
    c.setUseCompoundFile(cfs);
    if (noMerge) c.setMergePolicy(NoMergePolicy.INSTANCE);
    c.setOpenMode(IndexWriterConfig.OpenMode.CREATE);
    return c;
  }


  static String longText(java.util.Random r, int len) {
    StringBuilder sb = new StringBuilder();
    String[] words = {"alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu"};
    while (sb.length() < len) sb.append(words[r.nextInt(words.length)]).append(r.nextInt(5) == 0 ? ". " : " ");
    return sb.substring(0, len);
  }

  /** Documents exercising every stored-field type, big values (multi-chunk and sliced documents), empty documents. */
  static Document storedDoc(java.util.Random r, int i) {
    Document d = new Document();
    if (i % 11 == 5) return d; // empty document (nothing stored)
    int len = i % 10 == 0 ? 20000 + r.nextInt(3000) : (i % 37 == 0 ? 70000 : r.nextInt(200));
    d.add(new StoredField("s", longText(r, len)));
    if (i % 17 == 0) d.add(new StoredField("s", "caf\u00e9 \u65e5\u672c\u8a9e \uD83D\uDE00 end"));
    byte[] b = new byte[(i * 13) % 300 + (i % 41 == 0 ? 70000 : 0)];
    r.nextBytes(b);
    d.add(new StoredField("b", b));
    int[] ints = {i, -i, Integer.MAX_VALUE, Integer.MIN_VALUE, 0, 1, -1, 123456789};
    d.add(new StoredField("int", ints[i % ints.length]));
    long[] longs = {i * 1000L, i * 3600000L, i * 86400000L, r.nextLong(), Long.MIN_VALUE, Long.MAX_VALUE, 0L, 1L, -1L, 1416000000000L + i * 1000L, 1416000000000L + i * 3600000L, -i * 86400000L, 31L, 32L, 33L};
    d.add(new StoredField("long", longs[i % longs.length]));
    float[] floats = {0f, 1.5f, -2.5f, 3f, 100f, 125f, 126f, 127f, 128f, -1f, Float.MAX_VALUE, Float.MIN_VALUE, 1 / 3f, -0.0f, Float.NaN, Float.POSITIVE_INFINITY, Float.NEGATIVE_INFINITY, r.nextFloat()};
    d.add(new StoredField("float", floats[i % floats.length]));
    double[] doubles = {0d, 1.5d, -2.5d, 3d, 100d, 124d, 125d, 126d, 127d, -1d, Double.MAX_VALUE, Double.MIN_VALUE, 1 / 3.0, -0.0d, Double.NaN, 0.1f, 1e10, r.nextDouble(), (double) (1 / 3f), 2.5f};
    d.add(new StoredField("double", doubles[i % doubles.length]));
    if (i % 3 == 0) {
      d.add(new StoredField("int", i * 3));
      d.add(new StoredField("int", 7));
    }
    if (i % 4 == 0) {
      FieldType ft = new FieldType(TextField.TYPE_STORED);
      ft.setStoreTermVectors(true);
      ft.setOmitNorms(true);
      d.add(new Field("tv", "stored vector text " + i, ft));
      d.add(new StringField("id", "doc" + i, Field.Store.YES));
    }
    return d;
  }

  static void genStored(String out, String name, org.apache.lucene.codecs.lucene50.Lucene50StoredFieldsFormat.Mode mode) throws Exception {
    IndexWriterConfig c = cfg(false, true);
    c.setCodec(new org.apache.lucene.codecs.lucene50.Lucene50Codec(mode));
    java.util.Random r = new java.util.Random(12345);
    try (Directory dir = new NIOFSDirectory(Paths.get(out, name)); IndexWriter w = new IndexWriter(dir, c)) {
      for (int i = 0; i < 260; i++) {
        w.addDocument(storedDoc(r, i));
        if (i == 99 || i == 100 || i == 200) w.commit();
      }
      w.commit();
    }
  }

  static void gen(String out) throws Exception {
    // 1: three segments, compound files, user data
    try (Directory dir = new NIOFSDirectory(Paths.get(out, "gen-cfs")); IndexWriter w = new IndexWriter(dir, cfg(true, true))) {
      for (int i = 0; i < 12; i++) {
        w.addDocument(doc(i));
        if (i % 4 == 3) w.commit();
      }
      Map<String, String> ud = new TreeMap<>();
      ud.put("k1", "v1");
      ud.put("k2", "valeur é");
      w.setCommitData(ud);
      w.commit();
    }
    // 2: no compound files, deletes in two generations
    try (Directory dir = new NIOFSDirectory(Paths.get(out, "gen-nocfs-deletes")); IndexWriter w = new IndexWriter(dir, cfg(false, true))) {
      for (int i = 0; i < 20; i++) {
        w.addDocument(doc(i));
        if (i % 7 == 6) w.commit();
      }
      w.commit();
      w.deleteDocuments(new Term("id", "doc1"), new Term("id", "doc3"), new Term("id", "doc15"));
      w.commit();
      w.deleteDocuments(new Term("id", "doc2"), new Term("id", "doc8"));
      w.commit();
    }
    // 3: doc values updates (field infos generation, dv update files)
    try (Directory dir = new NIOFSDirectory(Paths.get(out, "gen-dvupdates")); IndexWriter w = new IndexWriter(dir, cfg(false, true))) {
      for (int i = 0; i < 9; i++) w.addDocument(doc(i));
      w.commit();
      w.updateNumericDocValue(new Term("id", "doc2"), "num", 4242L);
      w.commit();
      w.updateBinaryDocValue(new Term("id", "doc4"), "bin", new BytesRef("updated"));
      w.commit();
      w.updateNumericDocValue(new Term("id", "doc5"), "num", 17L);
      w.commit();
    }
    // 4: merged into a single segment (cfs), merge diagnostics
    try (Directory dir = new NIOFSDirectory(Paths.get(out, "gen-merged")); IndexWriter w = new IndexWriter(dir, cfg(true, false))) {
      for (int i = 0; i < 10; i++) {
        w.addDocument(doc(i));
        if (i % 3 == 2) w.commit();
      }
      w.deleteDocuments(new Term("id", "doc4"));
      w.commit();
      w.forceMerge(1);
      w.commit();
    }
    // 5: empty index
    try (Directory dir = new NIOFSDirectory(Paths.get(out, "gen-empty")); IndexWriter w = new IndexWriter(dir, cfg(true, true))) {
      w.commit();
    }
    // 6: all docs of a segment deleted, then a new segment
    try (Directory dir = new NIOFSDirectory(Paths.get(out, "gen-alldeleted")); IndexWriter w = new IndexWriter(dir, cfg(false, true))) {
      for (int i = 0; i < 4; i++) w.addDocument(doc(i));
      w.commit();
      for (int i = 4; i < 9; i++) w.addDocument(doc(i));
      w.commit();
      w.deleteDocuments(new Term("id", "doc0"), new Term("id", "doc1"), new Term("id", "doc2"), new Term("id", "doc3"), new Term("id", "doc6"));
      w.commit();
    }
  }

  /** Removes "(resource ...)" / "(resource=...)" (balanced parentheses): it embeds the input class names and paths. */
  static String stripResource(String m) {
    if (m == null) return "null";
    for (;;) {
      int i = m.indexOf("(resource");
      if (i < 0) return m;
      int depth = 0, j = i;
      for (; j < m.length(); j++) {
        char c = m.charAt(j);
        if (c == '(') depth++;
        else if (c == ')' && --depth == 0) break;
      }
      m = m.substring(0, i) + "(RES)" + m.substring(Math.min(j + 1, m.length()));
    }
  }

  /** Reads everything the metadata layer reads for a directory; returns "OK" or the exception. */
  static String touch(Directory dir) {
    try {
      SegmentInfos sis = SegmentInfos.readLatestCommit(dir);
      for (int i = 0; i < sis.size(); i++) {
        SegmentCommitInfo sci = sis.info(i);
        SegmentInfo si = sci.info;
        Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
        try {
          if (sci.hasFieldUpdates()) {
            si.getCodec().fieldInfosFormat().read(si.dir, si, Long.toString(sci.getFieldInfosGen(), Character.MAX_RADIX), IOContext.READONCE);
          } else {
            si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
          }
        } finally {
          if (si.getUseCompoundFile()) segDir.close();
        }
        if (sci.hasDeletions()) si.getCodec().liveDocsFormat().readLiveDocs(dir, sci, IOContext.READONCE);
      }
      return "OK " + sis.toString();
    } catch (Throwable t) {
      return "EX:" + t.getClass().getSimpleName() + ":" + stripResource(t.getMessage());
    }
  }

  static void copyDir(Path from, Path to) throws Exception {
    java.nio.file.Files.createDirectories(to);
    try (java.nio.file.DirectoryStream<Path> ds = java.nio.file.Files.newDirectoryStream(from)) {
      for (Path p : ds) java.nio.file.Files.copy(p, to.resolve(p.getFileName()), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
    }
  }

  /** corrupt DIR... : for each index and each metadata file, flips a byte / truncates, and prints the outcome (JSON). */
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
      Collections.sort(names);
      for (String n : names) {
        if (!(n.startsWith("segments_") || n.endsWith(".si") || n.endsWith(".fnm") || n.endsWith(".cfe") || n.endsWith(".liv") || n.endsWith(".del") || n.endsWith(".cfs"))) continue;
        long len = src.resolve(n).toFile().length();
        List<String> muts = new ArrayList<>();
        for (long off : new long[] {0, 4, 8, 13, 20, 33, len / 2, len - 17, len - 9, len - 1}) {
          if (off >= 0 && off < len) muts.add("x" + off);
        }
        muts.add("t" + (len - 1));
        muts.add("t" + (len / 2));
        muts.add("t0");
        for (String m : new java.util.LinkedHashSet<>(muts)) {
          Path d = tmp.resolve("w");
          if (java.nio.file.Files.exists(d)) {
            try (java.nio.file.DirectoryStream<Path> ds = java.nio.file.Files.newDirectoryStream(d)) {
              for (Path p : ds) java.nio.file.Files.delete(p);
            }
          }
          copyDir(src, d);
          Path f = d.resolve(n);
          byte[] data = java.nio.file.Files.readAllBytes(f);
          long v = Long.parseLong(m.substring(1));
          if (m.charAt(0) == 'x') {
            data[(int) v] ^= 0x55;
          } else {
            data = Arrays.copyOf(data, (int) v);
          }
          java.nio.file.Files.write(f, data);
          String res;
          try (Directory dir = new NIOFSDirectory(d)) {
            res = touch(dir);
          }
          if (!first) sb.append(',');
          first = false;
          sb.append(js(src.getFileName() + "/" + n + "/" + m)).append(':').append(js(res));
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
    if (args[0].equals("genstored")) {
      genStored(args[1], "stored-fast", org.apache.lucene.codecs.lucene50.Lucene50StoredFieldsFormat.Mode.BEST_SPEED);
      genStored(args[1], "stored-high", org.apache.lucene.codecs.lucene50.Lucene50StoredFieldsFormat.Mode.BEST_COMPRESSION);
      return;
    }
    if (args[0].equals("gen")) {
      gen(args[1]);
      return;
    }
    // dump: args[1..] are directories; the key is the last path component
    StringBuilder sb = new StringBuilder("{");
    for (int i = 1; i < args.length; i++) {
      Path p = Paths.get(args[i]);
      if (i > 1) sb.append(',');
      sb.append(js(p.getFileName().toString())).append(':');
      try (Directory dir = new NIOFSDirectory(p)) {
        sb.append(dumpIndex(dir));
      } catch (Throwable t) {
        sb.append("{\"error\":").append(js(t.getClass().getSimpleName() + ":" + t.getMessage())).append('}');
      }
    }
    System.out.println(sb.append('}'));
  }
}
