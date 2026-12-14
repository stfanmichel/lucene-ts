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

// Port of org.apache.lucene.codecs.lucene410.Lucene410DocValuesFormat (Lucene 5.2.1 backward-codecs).
// Read side only: fieldsConsumer (writing) is not ported.

import { UnsupportedOperationException } from "../../errors.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { DocValuesFormat } from "../DocValuesFormat.js";
import type { DocValuesProducer } from "../DocValuesProducer.js";
import { Lucene410DocValuesProducer } from "./Lucene410DocValuesProducer.js";

/**
 * Lucene 4.10 DocValues format.
 * @deprecated Only for reading old 4.x segments
 * <p>
 * Encodes the five per-document value types (Numeric, Binary, Sorted, SortedSet, SortedNumeric): delta-, table-, GCD-,
 * monotonic- and const-compressed numerics; fixed-, variable-width and prefix-compressed binaries; sorted, sortedset
 * and sortednumeric are composed from those. Files: <tt>.dvd</tt> (data) and <tt>.dvm</tt> (metadata).
 * @lucene.experimental
 */
export class Lucene410DocValuesFormat extends DocValuesFormat {
  static readonly DATA_CODEC = "Lucene410DocValuesData";
  static readonly DATA_EXTENSION = "dvd";
  static readonly META_CODEC = "Lucene410ValuesMetadata";
  static readonly META_EXTENSION = "dvm";
  static readonly VERSION_START = 0;
  static readonly VERSION_CURRENT = Lucene410DocValuesFormat.VERSION_START;
  static readonly NUMERIC = 0;
  static readonly BINARY = 1;
  static readonly SORTED = 2;
  static readonly SORTED_SET = 3;
  static readonly SORTED_NUMERIC = 4;

  /** Sole Constructor */
  constructor() {
    super("Lucene410");
  }

  fieldsConsumer(): never {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }

  fieldsProducer(state: SegmentReadState): DocValuesProducer {
    return new Lucene410DocValuesProducer(
      state,
      Lucene410DocValuesFormat.DATA_CODEC,
      Lucene410DocValuesFormat.DATA_EXTENSION,
      Lucene410DocValuesFormat.META_CODEC,
      Lucene410DocValuesFormat.META_EXTENSION,
    );
  }
}
