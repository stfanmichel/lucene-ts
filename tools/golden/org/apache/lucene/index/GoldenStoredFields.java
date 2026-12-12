package org.apache.lucene.index;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.zip.CRC32;

import org.apache.lucene.codecs.StoredFieldsReader;
import org.apache.lucene.document.Document;
import org.apache.lucene.document.DocumentStoredFieldVisitor;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.IOContext;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.BytesRef;

/**
 * dump DIR... : for every segment of every index, what the ORIGINAL stored fields reader returns for every document
 * (all fields, a field subset, and with a visitor that skips / stops), plus reader metadata. One JSON object.
 */
public class GoldenStoredFields {
  static String digest(byte[] b) {
    CRC32 crc = new CRC32();
    crc.update(b);
    return "d" + b.length + ":" + crc.getValue();
  }

  static String val(String s) {
    if (s.length() <= 40) return GoldenSegments.js(s);
    return GoldenSegments.js(digest(s.getBytes(StandardCharsets.UTF_8)));
  }

  static String dumpDoc(Document d) {
    StringBuilder sb = new StringBuilder("[");
    int i = 0;
    for (org.apache.lucene.index.IndexableField f : d) {
      if (i++ > 0) sb.append(',');
      String kind;
      String v;
      if (f.binaryValue() != null) {
        kind = "BytesRef";
        BytesRef br = f.binaryValue();
        v = digest(Arrays.copyOfRange(br.bytes, br.offset, br.offset + br.length));
      } else if (f.numericValue() != null) {
        kind = f.numericValue().getClass().getSimpleName();
        v = f.numericValue().toString() + "|" + f.stringValue();
      } else {
        kind = "String";
        String sv = f.stringValue();
        v = sv.length() <= 40 ? sv : digest(sv.getBytes(StandardCharsets.UTF_8));
      }
      sb.append(GoldenSegments.js(f.name() + "|" + kind + "|" + f.fieldType() + "|" + f.boost() + "|" + v));
    }
    return sb.append(']').toString();
  }

  /** Visitor that skips fields of odd position and stops after "stop" fields. */
  static class SkipStopVisitor extends StoredFieldVisitor {
    final StringBuilder log = new StringBuilder();
    int seen = 0;
    final int stop;

    SkipStopVisitor(int stop) {
      this.stop = stop;
    }

    @Override
    public Status needsField(FieldInfo fi) {
      int n = seen++;
      if (n >= stop) return Status.STOP;
      return n % 2 == 1 ? Status.NO : Status.YES;
    }

    @Override
    public void binaryField(FieldInfo fi, byte[] v) {
      log.append("B:").append(fi.name).append(':').append(digest(v)).append(';');
    }

    @Override
    public void stringField(FieldInfo fi, byte[] v) {
      log.append("S:").append(fi.name).append(':').append(digest(v)).append(';');
    }

    @Override
    public void intField(FieldInfo fi, int v) {
      log.append("I:").append(fi.name).append(':').append(v).append(';');
    }

    @Override
    public void longField(FieldInfo fi, long v) {
      log.append("L:").append(fi.name).append(':').append(v).append(';');
    }

    @Override
    public void floatField(FieldInfo fi, float v) {
      log.append("F:").append(fi.name).append(':').append(Float.floatToRawIntBits(v)).append(';');
    }

    @Override
    public void doubleField(FieldInfo fi, double v) {
      log.append("D:").append(fi.name).append(':').append(Double.doubleToRawLongBits(v)).append(';');
    }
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
        try (StoredFieldsReader r = si.getCodec().storedFieldsFormat().fieldsReader(segDir, si, fis, IOContext.READ)) {
          r.checkIntegrity();
          sb.append("\"reader\":").append(GoldenSegments.js(r.toString()));
          sb.append(",\"ram\":").append(r.ramBytesUsed());
          sb.append(",\"children\":").append(r.getChildResources().size());
          sb.append(",\"docs\":[");
          int max = si.maxDoc();
          for (int d = 0; d < max; d++) {
            DocumentStoredFieldVisitor v = new DocumentStoredFieldVisitor();
            r.visitDocument(d, v);
            if (d > 0) sb.append(',');
            sb.append(dumpDoc(v.getDocument()));
          }
          sb.append("],\"subset\":[");
          Set<String> names = new HashSet<>(Arrays.asList("int", "long", "id"));
          for (int d = max - 1; d >= 0; d -= 3) { // backwards, with a stride: exercises chunk (re)loading
            DocumentStoredFieldVisitor v = new DocumentStoredFieldVisitor(names);
            r.visitDocument(d, v);
            if (d != max - 1) sb.append(',');
            sb.append(dumpDoc(v.getDocument()));
          }
          sb.append("],\"skipstop\":[");
          for (int d = 0; d < max; d += 2) {
            SkipStopVisitor v = new SkipStopVisitor(d % 5 + 1);
            r.visitDocument(d, v);
            if (d > 0) sb.append(',');
            sb.append(GoldenSegments.js(v.log.toString()));
          }
          sb.append("],\"merge\":[");
          StoredFieldsReader m = r.getMergeInstance();
          try {
            for (int d = 0; d < max; d++) {
              DocumentStoredFieldVisitor v = new DocumentStoredFieldVisitor();
              m.visitDocument(d, v);
              if (d > 0) sb.append(',');
              sb.append(GoldenSegments.js(digest(dumpDoc(v.getDocument()).getBytes(StandardCharsets.UTF_8))));
            }
          } finally {
            if (m != r) m.close(); // old codecs return the reader itself
          }
          sb.append("],\"clone\":[");
          try (StoredFieldsReader c = r.clone()) {
            for (int d = max - 1; d >= 0; d--) {
              DocumentStoredFieldVisitor v = new DocumentStoredFieldVisitor();
              c.visitDocument(d, v);
              if (d != max - 1) sb.append(',');
              sb.append(GoldenSegments.js(digest(dumpDoc(v.getDocument()).getBytes(StandardCharsets.UTF_8))));
            }
          }
          sb.append(']');
        }
      } finally {
        if (si.getUseCompoundFile()) segDir.close();
      }
      sb.append('}');
    }
    return sb.append('}').toString();
  }

  /** Opens the stored fields of every segment, reads every document (mode "read") or only checks integrity (mode "check"). */
  static String touch(Directory dir, boolean check) {
    try {
      SegmentInfos sis = SegmentInfos.readLatestCommit(dir);
      StringBuilder sb = new StringBuilder();
      for (int s = 0; s < sis.size(); s++) {
        SegmentInfo si = sis.info(s).info;
        Directory segDir = si.getUseCompoundFile() ? si.getCodec().compoundFormat().getCompoundReader(dir, si, IOContext.READONCE) : dir;
        try {
          FieldInfos fis = si.getCodec().fieldInfosFormat().read(segDir, si, "", IOContext.READONCE);
          try (StoredFieldsReader r = si.getCodec().storedFieldsFormat().fieldsReader(segDir, si, fis, IOContext.READ)) {
            if (check) {
              r.checkIntegrity();
            } else {
              for (int d = 0; d < si.maxDoc(); d++) {
                DocumentStoredFieldVisitor v = new DocumentStoredFieldVisitor();
                r.visitDocument(d, v);
                sb.append(digest(dumpDoc(v.getDocument()).getBytes(StandardCharsets.UTF_8))).append(',');
              }
            }
          }
        } finally {
          if (si.getUseCompoundFile()) segDir.close();
        }
      }
      return "OK " + digest(sb.toString().getBytes(StandardCharsets.UTF_8));
    } catch (Throwable t) {
      return "EX:" + t.getClass().getSimpleName() + ":" + GoldenSegments.stripResource(t.getMessage());
    }
  }

  /** corrupt DIR... : flips bytes / truncates the stored fields files (.fdt .fdx, or .cfs) and prints the outcomes. */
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
        if (!(n.endsWith(".fdt") || n.endsWith(".fdx") || n.endsWith(".cfs"))) continue;
        if (!n.startsWith("_0") && !n.startsWith("_1")) continue; // keep the number of cases reasonable
        long len = src.resolve(n).toFile().length();
        List<String> muts = new ArrayList<>();
        for (long off : new long[] {0, 3, 4, 8, 13, 20, 24, 30, 33, 40, 60, 100, len / 5, len / 3, len / 2, 2 * len / 3, len - 40, len - 17, len - 9, len - 1}) {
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
          else data = Arrays.copyOf(data, v);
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
