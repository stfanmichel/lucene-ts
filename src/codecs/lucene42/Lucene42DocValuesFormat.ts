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

// Port of org.apache.lucene.codecs.lucene42.Lucene42DocValuesFormat (Lucene 5.2.1 backward-codecs).
// Read side only: fieldsConsumer (writing) is not ported.

import { UnsupportedOperationException } from "../../errors.js";
import type { SegmentReadState } from "../../index/SegmentReadState.js";
import { PackedInts } from "../../util/packed/PackedInts.js";
import { DocValuesFormat } from "../DocValuesFormat.js";
import type { DocValuesProducer } from "../DocValuesProducer.js";
import { Lucene42DocValuesProducer } from "./Lucene42DocValuesProducer.js";

/**
 * Lucene 4.2 DocValues format.
 * @deprecated Only for reading old 4.x segments
 */
export class Lucene42DocValuesFormat extends DocValuesFormat {
  static readonly MAX_BINARY_FIELD_LENGTH = (1 << 15) - 2;

  static readonly DATA_CODEC = "Lucene42DocValuesData";
  static readonly DATA_EXTENSION = "dvd";
  static readonly METADATA_CODEC = "Lucene42DocValuesMetadata";
  static readonly METADATA_EXTENSION = "dvm";

  readonly acceptableOverheadRatio: number;

  constructor(acceptableOverheadRatio: number = PackedInts.DEFAULT) {
    super("Lucene42");
    this.acceptableOverheadRatio = acceptableOverheadRatio;
  }

  fieldsConsumer(): never {
    throw new UnsupportedOperationException("this codec can only be used for reading");
  }

  fieldsProducer(state: SegmentReadState): DocValuesProducer {
    return new Lucene42DocValuesProducer(
      state,
      Lucene42DocValuesFormat.DATA_CODEC,
      Lucene42DocValuesFormat.DATA_EXTENSION,
      Lucene42DocValuesFormat.METADATA_CODEC,
      Lucene42DocValuesFormat.METADATA_EXTENSION,
    );
  }
}
