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

// Port of org.apache.lucene.codecs.lucene50.Lucene50Codec (Lucene 5.2.1) -- PARTIAL.
//
// The segment-level metadata formats (segment info, field infos, compound files, live docs) are real. The
// postings, doc values, term vectors and norms formats are not ported yet and throw
// UnsupportedOperationException: they arrive with milestones M3-M4 of ROADMAP-LECTURE.md, at which point this class
// gets its Java shape (per-field formats, Mode constructor) back.

import { UnsupportedOperationException } from "../../errors.js";
import { Codec } from "../Codec.js";
import type { CompoundFormat } from "../CompoundFormat.js";
import type { DocValuesFormat } from "../DocValuesFormat.js";
import type { FieldInfosFormat } from "../FieldInfosFormat.js";
import type { LiveDocsFormat } from "../LiveDocsFormat.js";
import type { NormsFormat } from "../NormsFormat.js";
import type { PostingsFormat } from "../PostingsFormat.js";
import type { SegmentInfoFormat } from "../SegmentInfoFormat.js";
import type { StoredFieldsFormat } from "../StoredFieldsFormat.js";
import type { TermVectorsFormat } from "../TermVectorsFormat.js";
import { Lucene50CompoundFormat } from "./Lucene50CompoundFormat.js";
import { Lucene50FieldInfosFormat } from "./Lucene50FieldInfosFormat.js";
import { Lucene50LiveDocsFormat } from "./Lucene50LiveDocsFormat.js";
import { Lucene50SegmentInfoFormat } from "./Lucene50SegmentInfoFormat.js";
import { Lucene50StoredFieldsFormat } from "./Lucene50StoredFieldsFormat.js";

/** Implements the Lucene 5.0 index format, with configurable per-field postings and docvalues formats. */
export class Lucene50Codec extends Codec {
  private readonly fieldInfosFormat_: FieldInfosFormat = new Lucene50FieldInfosFormat();
  private readonly segmentInfosFormat_: SegmentInfoFormat = new Lucene50SegmentInfoFormat();
  private readonly liveDocsFormat_: LiveDocsFormat = new Lucene50LiveDocsFormat();
  private readonly compoundFormat_: CompoundFormat = new Lucene50CompoundFormat();
  private readonly storedFieldsFormat_: StoredFieldsFormat = new Lucene50StoredFieldsFormat();

  /** Instantiates a new codec. */
  constructor() {
    super("Lucene50");
  }

  storedFieldsFormat(): StoredFieldsFormat {
    return this.storedFieldsFormat_;
  }

  termVectorsFormat(): TermVectorsFormat {
    throw new UnsupportedOperationException("Lucene50 term vectors format is not ported yet (milestone M4)");
  }

  postingsFormat(): PostingsFormat {
    throw new UnsupportedOperationException("Lucene50 postings format is not ported yet (milestone M3)");
  }

  fieldInfosFormat(): FieldInfosFormat {
    return this.fieldInfosFormat_;
  }

  segmentInfoFormat(): SegmentInfoFormat {
    return this.segmentInfosFormat_;
  }

  liveDocsFormat(): LiveDocsFormat {
    return this.liveDocsFormat_;
  }

  compoundFormat(): CompoundFormat {
    return this.compoundFormat_;
  }

  docValuesFormat(): DocValuesFormat {
    throw new UnsupportedOperationException("Lucene50 doc values format is not ported yet (milestone M4)");
  }

  normsFormat(): NormsFormat {
    throw new UnsupportedOperationException("Lucene50 norms format is not ported yet (milestone M4)");
  }
}
