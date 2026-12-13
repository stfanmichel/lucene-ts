package org.apache.lucene.codecs.blocktree;

import org.apache.lucene.index.Terms;

/** Package-private access to the block tree field readers (5.x FieldReader and the 4.x Lucene40FieldReader). */
public class GoldenBT {
  public static boolean isBlockTree(Terms t) {
    return t instanceof FieldReader || t instanceof Lucene40FieldReader;
  }

  public static long ram(Terms t) {
    return t instanceof FieldReader ? ((FieldReader) t).ramBytesUsed() : ((Lucene40FieldReader) t).ramBytesUsed();
  }

  public static String stats(Terms t) throws java.io.IOException {
    return t instanceof FieldReader ? ((FieldReader) t).getStats().toString() : ((Lucene40FieldReader) t).getStats().toString();
  }
}
