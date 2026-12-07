package org.apache.lucene.index;

import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import org.apache.lucene.codecs.TermVectorsReader;
import org.apache.lucene.store.Directory;
import org.apache.lucene.store.NIOFSDirectory;
import org.apache.lucene.util.Accountable;
import org.apache.lucene.util.Bits;

/**
 * dump DIR... : end-to-end view of every segment of every index through the ORIGINAL SegmentReader (stored fields, postings with
 * live docs, norms, doc values incl. generation updates, term vectors, field infos), as digests.
 */
public class GoldenSegReader {
  static String bits(Bits b, int maxDoc) {
    if (b == null) return "null";
    GoldenPostings.Crc c = new GoldenPostings.Crc();
    for (int d = 0; d < maxDoc; d++) c.add(d + " " + b.get(d));
    return c.result() + " len=" + b.length();
  }

  static String leaf(SegmentReader sr) throws Exception {
    int maxDoc = sr.maxDoc();
    StringBuilder sb = new StringBuilder("{");
    sb.append("\"name\":").append(GoldenSegments.js(sr.getSegmentName()));
    sb.append(",\"toString\":").append(GoldenSegments.js(sr.toString()));
    sb.append(",\"maxDoc\":").append(maxDoc).append(",\"numDocs\":").append(sr.numDocs());
    sb.append(",\"ram\":").append(sr.ramBytesUsed());
    List<String> ch = new ArrayList<>();
    for (Accountable a : sr.getChildResources()) ch.add(GoldenDocValues.tree(a, 2));
    sb.append(",\"children\":").append(GoldenReader.list(ch));
    sr.checkIntegrity();
    sb.append(",\"live\":").append(GoldenSegments.js(bits(sr.getLiveDocs(), maxDoc)));
    List<String> fis = new ArrayList<>();
    for (FieldInfo fi : sr.getFieldInfos()) {
      fis.add(fi.number + ":" + fi.name + ":" + fi.getIndexOptions() + ":" + fi.getDocValuesType() + ":" + fi.getDocValuesGen() + ":" + fi.hasNorms() + ":" + fi.hasVectors()
        + ":" + fi.hasPayloads() + ":" + fi.omitsNorms() + ":" + new TreeMap<>(fi.attributes()));
    }
    sb.append(",\"fieldInfos\":").append(GoldenReader.list(fis));
    // stored fields
    GoldenPostings.Crc sc = new GoldenPostings.Crc();
    for (int d = 0; d < maxDoc; d++) sc.add(d + " " + GoldenStoredFields.dumpDoc(sr.document(d)));
    sb.append(",\"stored\":\"").append(sc.result()).append("\"");
    // postings
    Fields fields = sr.fields();
    List<String> names = new ArrayList<>();
    if (fields != null) for (String f : fields) names.add(f);
    sb.append(",\"fieldNames\":").append(GoldenReader.list(names));
    GoldenPostings.Crc pc = new GoldenPostings.Crc();
    for (String f : names) pc.add(f + " " + GoldenPostings.dumpField(fields.terms(f), sr.getLiveDocs(), f));
    sb.append(",\"postings\":\"").append(pc.result()).append("\"");
    // norms / doc values through the LeafReader API
    List<String> norms = new ArrayList<>();
    List<String> dvs = new ArrayList<>();
    List<String> matrix = new ArrayList<>();
    for (FieldInfo fi : sr.getFieldInfos()) {
      NumericDocValues nv = sr.getNormValues(fi.name);
      if (nv == null) norms.add(fi.name + " null");
      else {
        GoldenPostings.Crc c = new GoldenPostings.Crc();
        for (int d = 0; d < maxDoc; d++) c.add(d + " " + nv.get(d));
        norms.add(fi.name + " " + c.result());
      }
      if (fi.getDocValuesType() != DocValuesType.NONE) {
        dvs.add(fi.name + " " + GoldenDocValues.dumpField(sr.getDocValuesReader(), fi, maxDoc));
        matrix.add(fi.name + " " + (sr.getNumericDocValues(fi.name) != null) + (sr.getBinaryDocValues(fi.name) != null) + (sr.getSortedDocValues(fi.name) != null)
          + (sr.getSortedNumericDocValues(fi.name) != null) + (sr.getSortedSetDocValues(fi.name) != null) + " " + bits(sr.getDocsWithField(fi.name), maxDoc));
        // LeafReader-level values must agree with the producer-level dump
        GoldenPostings.Crc c = new GoldenPostings.Crc();
        switch (fi.getDocValuesType()) {
          case NUMERIC: { NumericDocValues x = sr.getNumericDocValues(fi.name); for (int d = 0; d < maxDoc; d++) c.add(d + " " + x.get(d)); break; }
          case BINARY: { BinaryDocValues x = sr.getBinaryDocValues(fi.name); for (int d = 0; d < maxDoc; d++) c.add(d + " " + GoldenPostings.h(x.get(d))); break; }
          case SORTED: { SortedDocValues x = sr.getSortedDocValues(fi.name); for (int d = 0; d < maxDoc; d++) c.add(d + " " + x.getOrd(d) + " " + GoldenPostings.h(x.get(d))); break; }
          case SORTED_NUMERIC: {
            SortedNumericDocValues x = sr.getSortedNumericDocValues(fi.name);
            for (int d = 0; d < maxDoc; d++) { x.setDocument(d); StringBuilder v = new StringBuilder(); for (int i = 0; i < x.count(); i++) v.append(x.valueAt(i)).append(','); c.add(d + " " + v); }
            break;
          }
          default: {
            SortedSetDocValues x = sr.getSortedSetDocValues(fi.name);
            for (int d = 0; d < maxDoc; d++) { x.setDocument(d); StringBuilder v = new StringBuilder(); long o; while ((o = x.nextOrd()) != SortedSetDocValues.NO_MORE_ORDS) v.append(o).append(':').append(GoldenPostings.h(x.lookupOrd(o))).append(','); c.add(d + " " + v); }
          }
        }
        dvs.add(fi.name + " leaf " + c.result());
      }
    }
    sb.append(",\"norms\":").append(GoldenReader.list(norms));
    sb.append(",\"dv\":").append(GoldenReader.list(dvs));
    sb.append(",\"dvMatrix\":").append(GoldenReader.list(matrix));
    sb.append(",\"dvMissing\":").append(GoldenSegments.js("" + sr.getNumericDocValues("no_such_field") + sr.getDocsWithField("no_such_field") + sr.getNormValues("no_such_field")));
    // term vectors
    TermVectorsReader tvr = sr.getTermVectorsReader();
    if (tvr == null) sb.append(",\"vectors\":\"none\"");
    else {
      GoldenPostings.Crc tc = new GoldenPostings.Crc();
      for (int d = 0; d < maxDoc; d++) tc.add(d + " " + GoldenVectors.dumpDoc(tvr, d));
      sb.append(",\"vectors\":\"").append(tc.result()).append("\"");
      sb.append(",\"vector0\":").append(GoldenSegments.js(maxDoc > 0 ? "" + (sr.getTermVectors(0) == null) : "-"));
    }
    sb.append(",\"docOOB\":").append(GoldenSegments.js(GoldenReader.tryOp(() -> { sr.document(maxDoc, new GoldenReader.DocumentStoredFieldVisitorStub()); return "ok"; })));
    sb.append(",\"ram2\":").append(sr.ramBytesUsed());
    return sb.append('}').toString();
  }

  static String index(Directory dir) throws Exception {
    StringBuilder sb = new StringBuilder("[");
    try (DirectoryReader r = DirectoryReader.open(dir)) {
      for (int i = 0; i < r.leaves().size(); i++) {
        if (i > 0) sb.append(',');
        sb.append(leaf((SegmentReader) r.leaves().get(i).reader()));
      }
    }
    return sb.append(']').toString();
  }

  public static void main(String[] args) throws Exception {
    StringBuilder sb = new StringBuilder("{");
    for (int i = 1; i < args.length; i++) {
      Path p = Paths.get(args[i]);
      if (i > 1) sb.append(',');
      sb.append(GoldenSegments.js(p.getFileName().toString())).append(':');
      try (Directory dir = new NIOFSDirectory(p)) {
        sb.append(index(dir));
      } catch (Throwable t) {
        sb.append("{\"error\":").append(GoldenSegments.js(GoldenReader.ex(t))).append('}');
      }
    }
    System.out.println(sb.append('}'));
  }
}
