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
// Port of org.apache.lucene.codecs.lucene41.Lucene41Codec (Lucene 5.2.1, backward-codecs). Read only.

import { Codec } from "../Codec.js";
import type { CompoundFormat } from "../CompoundFormat.js";
import { DocValuesFormat } from "../DocValuesFormat.js";
import type { FieldInfosFormat } from "../FieldInfosFormat.js";
import type { LiveDocsFormat } from "../LiveDocsFormat.js";
import type { NormsFormat } from "../NormsFormat.js";
import { PostingsFormat } from "../PostingsFormat.js";
import { PerFieldPostingsFormat } from "../perfield/PerFieldPostingsFormat.js";
import type { SegmentInfoFormat } from "../SegmentInfoFormat.js";
import type { StoredFieldsFormat } from "../StoredFieldsFormat.js";
import type { TermVectorsFormat } from "../TermVectorsFormat.js";
import { Lucene40CompoundFormat } from "../lucene40/Lucene40CompoundFormat.js";
import { Lucene40LiveDocsFormat } from "../lucene40/Lucene40LiveDocsFormat.js";
import { Lucene41StoredFieldsFormat } from "../lucene41/Lucene41StoredFieldsFormat.js";
import { Lucene40TermVectorsFormat } from "../lucene40/Lucene40TermVectorsFormat.js";
import { Lucene40FieldInfosFormat } from "../lucene40/Lucene40FieldInfosFormat.js";
import { Lucene40SegmentInfoFormat } from "../lucene40/Lucene40SegmentInfoFormat.js";
import { Lucene40NormsFormat } from "../lucene40/Lucene40NormsFormat.js";
import { Lucene40DocValuesFormat } from "../lucene40/Lucene40DocValuesFormat.js";

/**
 * Reader for the 4.1 file format.
 * @deprecated Only for reading old 4.1 segments
 */
export class Lucene41Codec extends Codec {
  private readonly fieldsFormat_: StoredFieldsFormat = new Lucene41StoredFieldsFormat();
  private readonly vectorsFormat_: TermVectorsFormat = new Lucene40TermVectorsFormat();
  private readonly fieldInfosFormat_: FieldInfosFormat = new Lucene40FieldInfosFormat();
  private readonly infosFormat_: SegmentInfoFormat = new Lucene40SegmentInfoFormat();
  private readonly liveDocsFormat_: LiveDocsFormat = new Lucene40LiveDocsFormat();
  private readonly compoundFormat_: CompoundFormat = new Lucene40CompoundFormat();
  private readonly normsFormat_: NormsFormat = new Lucene40NormsFormat();
  private readonly postingsFormat_: PostingsFormat;
  private defaultFormat_: PostingsFormat | null = null;
  private readonly dvFormat_: DocValuesFormat = new Lucene40DocValuesFormat();

  /** Sole constructor. */
  constructor() {
    super("Lucene41");
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const codec = this;
    this.postingsFormat_ = new (class extends PerFieldPostingsFormat {
      constructor() {
        super();
      }
      getPostingsFormatForField(field: string): PostingsFormat {
        return codec.getPostingsFormatForField(field);
      }
    })();
  }

  storedFieldsFormat(): StoredFieldsFormat {
    return this.fieldsFormat_;
  }

  termVectorsFormat(): TermVectorsFormat {
    return this.vectorsFormat_;
  }

  postingsFormat(): PostingsFormat {
    return this.postingsFormat_;
  }

  fieldInfosFormat(): FieldInfosFormat {
    return this.fieldInfosFormat_;
  }

  segmentInfoFormat(): SegmentInfoFormat {
    return this.infosFormat_;
  }

  liveDocsFormat(): LiveDocsFormat {
    return this.liveDocsFormat_;
  }

  compoundFormat(): CompoundFormat {
    return this.compoundFormat_;
  }

  /** Resolved lazily: formats are registered by DefaultCodecs. */
  getPostingsFormatForField(_field: string): PostingsFormat {
    if (this.defaultFormat_ === null) this.defaultFormat_ = PostingsFormat.forName("Lucene41");
    return this.defaultFormat_;
  }

  docValuesFormat(): DocValuesFormat {
    return this.dvFormat_;
  }

  normsFormat(): NormsFormat {
    return this.normsFormat_;
  }
}
