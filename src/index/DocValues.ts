/*
 * Licensed to the Apache Software Foundation (ASF) under one or more
 * contributor license agreements.  See the NOTICE file distributed with
 * this work for additional information regarding copyright ownership.
 * The ASF licenses this file to You under the Apache License, Version 2.0
 * (the "License"); you may not use this file except in compliance with
 * the License.  You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Port of org.apache.lucene.index.DocValues (Lucene 5.2.1). Java long values are bigints.

import { IllegalStateException } from "../errors.js";
import { Bits } from "../util/Bits.js";
import { BytesRef } from "../util/BytesRef.js";
import { BinaryDocValues } from "./BinaryDocValues.js";
import { DocValuesType } from "./DocValuesType.js";
import type { LeafReader } from "./LeafReader.js";
import { NumericDocValues } from "./NumericDocValues.js";
import type { RandomAccessOrds } from "./RandomAccessOrds.js";
import { SingletonSortedNumericDocValues } from "./SingletonSortedNumericDocValues.js";
import { SingletonSortedSetDocValues } from "./SingletonSortedSetDocValues.js";
import { SortedDocValues } from "./SortedDocValues.js";
import { SortedNumericDocValues } from "./SortedNumericDocValues.js";
import { SortedSetDocValues } from "./SortedSetDocValues.js";

/** This class contains utility methods and constants for DocValues */
export class DocValues {
  /* no instantiation */
  private constructor() {}

  /** An empty BinaryDocValues which returns {@link BytesRef.EMPTY_BYTES} for every document */
  static emptyBinary(): BinaryDocValues {
    const empty = new BytesRef();
    return new (class extends BinaryDocValues {
      constructor() {
        super();
      }
      get(_docID: number): BytesRef {
        return empty;
      }
    })();
  }

  /** An empty NumericDocValues which returns zero for every document */
  static emptyNumeric(): NumericDocValues {
    return new (class extends NumericDocValues {
      constructor() {
        super();
      }
      get(_docID: number): bigint {
        return 0n;
      }
    })();
  }

  /** An empty SortedDocValues which returns {@link BytesRef.EMPTY_BYTES} for every document */
  static emptySorted(): SortedDocValues {
    const empty = new BytesRef();
    return new (class extends SortedDocValues {
      constructor() {
        super();
      }
      getOrd(_docID: number): number {
        return -1;
      }
      lookupOrd(_ord: number): BytesRef {
        return empty;
      }
      getValueCount(): number {
        return 0;
      }
    })();
  }

  /** An empty SortedNumericDocValues which returns zero values for every document */
  static emptySortedNumeric(maxDoc: number): SortedNumericDocValues {
    return DocValues.singleton(DocValues.emptyNumeric(), new Bits.MatchNoBits(maxDoc));
  }

  /** An empty SortedDocValues which returns {@link SortedSetDocValues.NO_MORE_ORDS} for every document */
  static emptySortedSet(): RandomAccessOrds {
    return DocValues.singletonSorted(DocValues.emptySorted());
  }

  /** Returns a multi-valued view over the provided SortedDocValues (Java: singleton(SortedDocValues)) */
  static singletonSorted(dv: SortedDocValues): RandomAccessOrds {
    return new SingletonSortedSetDocValues(dv);
  }

  /** Returns a single-valued view of the SortedSetDocValues, if it was previously wrapped with {@link singletonSorted}, or null. */
  static unwrapSingleton(dv: SortedSetDocValues): SortedDocValues | null;
  /** Returns a single-valued view of the SortedNumericDocValues, if it was previously wrapped with {@link singleton}, or null. */
  static unwrapSingleton(dv: SortedNumericDocValues): NumericDocValues | null;
  static unwrapSingleton(dv: SortedSetDocValues | SortedNumericDocValues): SortedDocValues | NumericDocValues | null {
    if (dv instanceof SingletonSortedSetDocValues) {
      return dv.getSortedDocValues();
    } else if (dv instanceof SingletonSortedNumericDocValues) {
      return dv.getNumericDocValues();
    } else {
      return null;
    }
  }

  /** Returns the documents with a value for the SortedNumericDocValues, if it was previously wrapped with {@link singleton}, or null. */
  static unwrapSingletonBits(dv: SortedNumericDocValues): Bits | null {
    if (dv instanceof SingletonSortedNumericDocValues) {
      return dv.getDocsWithField();
    } else {
      return null;
    }
  }

  /** Returns a multi-valued view over the provided NumericDocValues */
  static singleton(dv: NumericDocValues, docsWithField: Bits | null): SortedNumericDocValues {
    return new SingletonSortedNumericDocValues(dv, docsWithField);
  }

  /** Returns a Bits representing all documents from <code>dv</code> that have a value. */
  static docsWithValue(dv: SortedDocValues | SortedSetDocValues | SortedNumericDocValues, maxDoc: number): Bits {
    if (dv instanceof SortedDocValues) {
      return {
        get: (index: number): boolean => dv.getOrd(index) >= 0,
        length: (): number => maxDoc,
      };
    } else if (dv instanceof SortedSetDocValues) {
      return {
        get: (index: number): boolean => {
          dv.setDocument(index);
          return dv.nextOrd() !== SortedSetDocValues.NO_MORE_ORDS;
        },
        length: (): number => maxDoc,
      };
    } else {
      return {
        get: (index: number): boolean => {
          dv.setDocument(index);
          return dv.count() !== 0;
        },
        length: (): number => maxDoc,
      };
    }
  }

  // some helpers, for transition from fieldcache apis.
  // as opposed to the LeafReader apis (which must be strict for consistency), these are lenient

  // helper method: to give a nice error when LeafReader.getXXXDocValues returns null.
  private static checkField(in_: LeafReader, field: string, ...expected: DocValuesType[]): void {
    const fi = in_.getFieldInfos().fieldInfo(field);
    if (fi !== null) {
      const actual = fi.getDocValuesType();
      throw new IllegalStateException(
        "unexpected docvalues type " +
          DocValuesType[actual] +
          " for field '" +
          field +
          "' " +
          (expected.length === 1 ? "(expected=" + DocValuesType[expected[0]!] : "(expected one of [" + expected.map((e) => DocValuesType[e]).join(", ") + "]") +
          "). " +
          "Use UninvertingReader or index with docvalues.",
      );
    }
  }

  /** Returns NumericDocValues for the field, or {@link emptyNumeric} if it has none. */
  static getNumeric(reader: LeafReader, field: string): NumericDocValues {
    const dv = reader.getNumericDocValues(field);
    if (dv === null) {
      DocValues.checkField(reader, field, DocValuesType.NUMERIC);
      return DocValues.emptyNumeric();
    } else {
      return dv;
    }
  }

  /** Returns BinaryDocValues for the field, or {@link emptyBinary} if it has none. */
  static getBinary(reader: LeafReader, field: string): BinaryDocValues {
    let dv: BinaryDocValues | null = reader.getBinaryDocValues(field);
    if (dv === null) {
      dv = reader.getSortedDocValues(field);
      if (dv === null) {
        DocValues.checkField(reader, field, DocValuesType.BINARY, DocValuesType.SORTED);
        return DocValues.emptyBinary();
      }
    }
    return dv;
  }

  /** Returns SortedDocValues for the field, or {@link emptySorted} if it has none. */
  static getSorted(reader: LeafReader, field: string): SortedDocValues {
    const dv = reader.getSortedDocValues(field);
    if (dv === null) {
      DocValues.checkField(reader, field, DocValuesType.SORTED);
      return DocValues.emptySorted();
    } else {
      return dv;
    }
  }

  /** Returns SortedNumericDocValues for the field, or {@link emptySortedNumeric} if it has none. */
  static getSortedNumeric(reader: LeafReader, field: string): SortedNumericDocValues {
    const dv = reader.getSortedNumericDocValues(field);
    if (dv === null) {
      const single = reader.getNumericDocValues(field);
      if (single === null) {
        DocValues.checkField(reader, field, DocValuesType.SORTED_NUMERIC, DocValuesType.NUMERIC);
        return DocValues.emptySortedNumeric(reader.maxDoc());
      }
      const bits = reader.getDocsWithField(field);
      return DocValues.singleton(single, bits);
    }
    return dv;
  }

  /** Returns SortedSetDocValues for the field, or {@link emptySortedSet} if it has none. */
  static getSortedSet(reader: LeafReader, field: string): SortedSetDocValues {
    const dv = reader.getSortedSetDocValues(field);
    if (dv === null) {
      const sorted = reader.getSortedDocValues(field);
      if (sorted === null) {
        DocValues.checkField(reader, field, DocValuesType.SORTED, DocValuesType.SORTED_SET);
        return DocValues.emptySortedSet();
      }
      return DocValues.singletonSorted(sorted);
    }
    return dv;
  }

  /** Returns a Bits representing all documents from <code>reader</code> that have a value in the requested field. */
  static getDocsWithField(reader: LeafReader, field: string): Bits {
    const dv = reader.getDocsWithField(field);
    if (dv === null) {
      DocValues.checkField(reader, field, DocValuesType.BINARY, DocValuesType.NUMERIC, DocValuesType.SORTED, DocValuesType.SORTED_NUMERIC, DocValuesType.SORTED_SET);
      return new Bits.MatchNoBits(reader.maxDoc());
    } else {
      return dv;
    }
  }
}
