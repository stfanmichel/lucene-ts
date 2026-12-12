package org.apache.lucene.util;

/** ShallowSizes CLASS... : prints RamUsageEstimator.shallowSizeOfInstance(class) as measured on this JVM (constants for the port). */
public class ShallowSizes {
  public static void main(String[] args) throws Exception {
    for (String a : args) {
      Class<?> c = Class.forName(a);
      System.out.println(a + " " + RamUsageEstimator.shallowSizeOfInstance(c));
    }
  }
}
