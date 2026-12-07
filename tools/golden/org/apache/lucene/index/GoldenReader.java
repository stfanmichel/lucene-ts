package org.apache.lucene.index;

import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import org.apache.lucene.document.Document;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.Accountable;
import org.apache.lucene.util.Accountables;
import org.apache.lucene.util.Bits;
import org.apache.lucene.util.BytesRef;

/**
 * dump DIR... : what the ORIGINAL DirectoryReader / SegmentReader / MultiFields return for every index (only indexes without
 * norms / doc values / term vectors can be read by the TypeScript port for now).
 */
public class GoldenReader {
  static String ex(Throwable t) { return t.getClass().getSimpleName() + ":" + GoldenSegments.stripResource(t.getMessage()); }

  interface Op { String run() throws Exception; }

  static String tryOp(Op op) {
    try { return op.run(); } catch (Throwable t) { return "EX:" + ex(t); }
  }

  static String list(List<String> l) {
    StringBuilder sb = new StringBuilder("[");
    for (int i = 0; i < l.size(); i++) sb.append(i > 0 ? "," : "").append(GoldenSegments.js(l.get(i)));
    return sb.append(']').toString();
  }

  static String commitInfo(IndexCommit c) throws Exception {
    List<String> files = new ArrayList<>(c.getFileNames());
    Collections.sort(files);
    List<String> ud = new ArrayList<>();
    for (java.util.Map.Entry<String, String> e : new java.util.TreeMap<>(c.getUserData()).entrySet()) ud.add(e.getKey() + "=" + e.getValue());
    return "{\"name\":" + GoldenSegments.js(c.getSegmentsFileName()) + ",\"gen\":" + c.getGeneration() + ",\"segs\":" + c.getSegmentCount()
      + ",\"deleted\":" + c.isDeleted() + ",\"files\":" + list(files) + ",\"userData\":" + list(ud) + ",\"toString\":" + GoldenSegments.js(c.toString()) + "}";
  }

  static String termProbe(IndexReader r, String field, String text) throws Exception {
    Term t = new Term(field, text);
    return field + ":" + text + " df=" + r.docFreq(t) + " ttf=" + r.totalTermFreq(t);
  }

  static String leafDump(LeafReader lr) throws Exception {
    StringBuilder sb = new StringBuilder("{");
    SegmentReader sr = (SegmentReader) lr;
    sb.append("\"name\":").append(GoldenSegments.js(sr.getSegmentName()));
    sb.append(",\"toString\":").append(GoldenSegments.js(sr.toString()));
    sb.append(",\"maxDoc\":").append(sr.maxDoc()).append(",\"numDocs\":").append(sr.numDocs()).append(",\"hasDeletions\":").append(sr.hasDeletions());
    sb.append(",\"liveDocs\":").append(sr.getLiveDocs() != null ? sr.getLiveDocs().length() : -1);
    sb.append(",\"ram\":").append(sr.ramBytesUsed());
    List<String> res = new ArrayList<>();
    for (Accountable a : sr.getChildResources()) res.add(a.toString() + "|" + a.ramBytesUsed());
    sb.append(",\"children\":").append(list(res));
    sr.checkIntegrity();
    List<String> fis = new ArrayList<>();
    for (FieldInfo fi : sr.getFieldInfos()) fis.add(fi.number + ":" + fi.name + ":" + fi.getIndexOptions());
    sb.append(",\"fieldInfos\":").append(list(fis));
    sb.append(",\"fields\":").append(sr.fields().size());
    sb.append(",\"dv\":").append(GoldenSegments.js("" + sr.getNumericDocValues("f_pos") + sr.getBinaryDocValues("id") + sr.getSortedDocValues("id") + sr.getNormValues("f_pos") + sr.getDocsWithField("id")));
    sb.append(",\"probes\":").append(list(Arrays.asList(
      termProbe(sr, "f_pos", "common"), termProbe(sr, "f_docs", "t00001"), termProbe(sr, "f_off", "t00042"), termProbe(sr, "nofield", "x"), termProbe(sr, "f_pay", "zzzz"))));
    sb.append(",\"sumDocFreq\":").append(sr.getSumDocFreq("f_pos")).append(",\"docCount\":").append(sr.getDocCount("f_pos")).append(",\"sumTTF\":").append(sr.getSumTotalTermFreq("f_pos"));
    sb.append(",\"sumDocFreqMissing\":").append(sr.getSumDocFreq("nofield")).append(",\"docCountMissing\":").append(sr.getDocCount("nofield"));
    PostingsEnum pe = sr.postings(new Term("f_pos", "common"), PostingsEnum.POSITIONS);
    GoldenPostings.Crc c = new GoldenPostings.Crc();
    if (pe != null) GoldenPostings.drain(pe, PostingsEnum.POSITIONS, c, true, Integer.MAX_VALUE);
    sb.append(",\"postings\":\"").append(pe == null ? "null" : c.result()).append("\"");
    sb.append(",\"postingsMissing\":").append(sr.postings(new Term("f_pos", "nothere")) == null);
    sb.append(",\"docOutOfBounds\":").append(GoldenSegments.js(tryOp(() -> { sr.document(sr.maxDoc(), new DocumentStoredFieldVisitorStub()); return "ok"; })));
    sb.append(",\"tvOutOfBounds\":").append(GoldenSegments.js(tryOp(() -> "" + sr.getTermVectors(sr.maxDoc()))));
    sb.append(",\"refCount\":").append(sr.getRefCount());
    return sb.append('}').toString();
  }

  static class DocumentStoredFieldVisitorStub extends StoredFieldVisitor {
    @Override public Status needsField(FieldInfo fieldInfo) { return Status.NO; }
  }

  static String fieldsDump(IndexReader r, String label) throws Exception {
    Fields fields = MultiFields.getFields(r);
    Bits live = MultiFields.getLiveDocs(r);
    StringBuilder sb = new StringBuilder("{");
    sb.append("\"size\":").append(fields.size());
    List<String> names = new ArrayList<>();
    for (String f : fields) names.add(f);
    sb.append(",\"names\":").append(list(names));
    sb.append(",\"live\":").append(live == null ? "null" : "{\"len\":" + live.length() + "}");
    if (live != null) {
      GoldenPostings.Crc c = new GoldenPostings.Crc();
      for (int i = 0; i < live.length(); i++) c.add(i + " " + live.get(i));
      sb.append(",\"liveCrc\":\"").append(c.result()).append("\"");
    }
    sb.append(",\"fields\":{");
    boolean first = true;
    for (String f : names) {
      if (!first) sb.append(',');
      first = false;
      sb.append(GoldenSegments.js(f)).append(':').append(GoldenPostings.dumpField(fields.terms(f), live, f));
    }
    sb.append("},\"missing\":").append(fields.terms("nonexistent") == null);
    sb.append(",\"getTerms\":").append(MultiFields.getTerms(r, "f_pos") != null);
    PostingsEnum pe = MultiFields.getTermDocsEnum(r, live, "f_pos", new BytesRef("common"));
    GoldenPostings.Crc c1 = new GoldenPostings.Crc();
    if (pe != null) GoldenPostings.drain(pe, PostingsEnum.FREQS, c1, false, Integer.MAX_VALUE);
    sb.append(",\"docsEnum\":\"").append(pe == null ? "null" : c1.result()).append("\"");
    PostingsEnum pp = MultiFields.getTermPositionsEnum(r, live, "f_pay", new BytesRef("common"));
    GoldenPostings.Crc c2 = new GoldenPostings.Crc();
    if (pp != null) GoldenPostings.drain(pp, PostingsEnum.ALL, c2, true, Integer.MAX_VALUE);
    sb.append(",\"positionsEnum\":\"").append(pp == null ? "null" : c2.result()).append("\"");
    sb.append(",\"docsEnumMissing\":").append(MultiFields.getTermDocsEnum(r, live, "f_pos", new BytesRef("nothere")) == null);
    return sb.append('}').toString();
  }

  static String readerDump(Directory dir) throws Exception {
    StringBuilder sb = new StringBuilder("{");
    sb.append("\"indexExists\":").append(DirectoryReader.indexExists(dir));
    List<String> commits = new ArrayList<>();
    try {
      for (IndexCommit c : DirectoryReader.listCommits(dir)) commits.add(commitInfo(c));
    } catch (Throwable t) { commits.add("EX:" + ex(t)); }
    sb.append(",\"commits\":[");
    for (int i = 0; i < commits.size(); i++) sb.append(i > 0 ? "," : "").append(commits.get(i).startsWith("{") ? commits.get(i) : GoldenSegments.js(commits.get(i)));
    sb.append("]");
    if (!DirectoryReader.indexExists(dir)) {
      sb.append(",\"open\":").append(GoldenSegments.js(tryOp(() -> { DirectoryReader.open(dir); return "ok"; })));
      return sb.append('}').toString();
    }
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      sb.append(",\"toString\":").append(GoldenSegments.js(r.toString()));
      sb.append(",\"numDocs\":").append(r.numDocs()).append(",\"maxDoc\":").append(r.maxDoc()).append(",\"numDeleted\":").append(r.numDeletedDocs()).append(",\"hasDeletions\":").append(r.hasDeletions());
      sb.append(",\"version\":").append(r.getVersion()).append(",\"current\":").append(r.isCurrent()).append(",\"refCount\":").append(r.getRefCount());
      sb.append(",\"indexCommit\":").append(commitInfo(r.getIndexCommit()));
      sb.append(",\"reopen\":").append(DirectoryReader.openIfChanged(r) == null);
      List<IndexCommit> cs = DirectoryReader.listCommits(dir);
      DirectoryReader old = DirectoryReader.openIfChanged(r, cs.get(0));
      sb.append(",\"reopenOldest\":").append(old == null ? "null" : GoldenSegments.js(old.toString()));
      if (old != null) old.close();
      sb.append(",\"leaves\":[");
      for (int i = 0; i < r.leaves().size(); i++) {
        LeafReaderContext ctx = r.leaves().get(i);
        if (i > 0) sb.append(',');
        sb.append("{\"ord\":").append(ctx.ord).append(",\"docBase\":").append(ctx.docBase).append(",\"docBaseInParent\":").append(ctx.docBaseInParent).append(",\"ordInParent\":").append(ctx.ordInParent)
          .append(",\"top\":").append(ctx.isTopLevel).append(",\"reader\":").append(leafDump(ctx.reader())).append('}');
      }
      sb.append("]");
      IndexReaderContext top = r.getContext();
      sb.append(",\"context\":{\"children\":").append(top.children().size()).append(",\"leaves\":").append(top.leaves().size()).append(",\"top\":").append(top.isTopLevel).append("}");
      sb.append(",\"probes\":").append(list(Arrays.asList(
        termProbe(r, "f_pos", "common"), termProbe(r, "f_docs", "t00001"), termProbe(r, "f_off", "t00042"), termProbe(r, "nofield", "x"), termProbe(r, "f_pay", "single5"), termProbe(r, "f_freqs", "t05000"))));
      List<String> sums = new ArrayList<>();
      for (String f : new String[] {"f_docs", "f_freqs", "f_pos", "f_off", "f_pay", "id", "nofield"}) sums.add(f + " " + r.getSumDocFreq(f) + " " + r.getDocCount(f) + " " + r.getSumTotalTermFreq(f));
      sb.append(",\"sums\":").append(list(sums));
      List<String> docs = new ArrayList<>();
      for (int d = 0; d < r.maxDoc(); d += Math.max(1, r.maxDoc() / 50)) { Document doc = r.document(d); docs.add(d + ":" + doc.getFields().size() + ":" + r.document(d, Collections.singleton("id")).getFields().size()); }
      sb.append(",\"docs\":").append(list(docs));
      sb.append(",\"docMinus\":").append(GoldenSegments.js(tryOp(() -> "" + r.document(-1))));
      sb.append(",\"docMax\":").append(GoldenSegments.js(tryOp(() -> "" + r.document(r.maxDoc()))));
      List<String> tv = new ArrayList<>();
      for (int d = 0; d < r.maxDoc(); d += Math.max(1, r.maxDoc() / 20)) tv.add(d + ":" + (r.getTermVectors(d) == null ? "null" : "fields") + ":" + r.getTermVector(d, "f_pos"));
      sb.append(",\"termVectors\":").append(list(tv));
      sb.append(",\"fields\":").append(fieldsDump(r, "dir"));
      // MultiReader over the same reader twice (not closing) and a nested composite
      try (MultiReader mr = new MultiReader(new IndexReader[] {r, r}, false)) {
        sb.append(",\"multi\":{\"toString\":").append(GoldenSegments.js(mr.toString().replaceAll("StandardDirectoryReader\\([^)]*\\)", "SDR")));
        sb.append(",\"numDocs\":").append(mr.numDocs()).append(",\"maxDoc\":").append(mr.maxDoc()).append(",\"leaves\":").append(mr.leaves().size());
        sb.append(",\"probes\":").append(list(Arrays.asList(termProbe(mr, "f_pos", "common"), termProbe(mr, "f_docs", "t00001"))));
        sb.append(",\"refCount\":").append(r.getRefCount());
        sb.append(",\"fields\":").append(fieldsDump(mr, "multi"));
        sb.append("}");
      }
      sb.append(",\"refCountAfter\":").append(r.getRefCount());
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
        sb.append(readerDump(dir));
      } catch (Throwable t) {
        sb.append("{\"error\":").append(GoldenSegments.js(ex(t))).append('}');
      }
    }
    System.out.println(sb.append('}'));
  }
}
