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
// Port of org.apache.lucene.codecs.lucene410.Lucene410Codec (Lucene 5.2.1, backward-codecs). Read only.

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
import { Lucene42TermVectorsFormat } from "../lucene42/Lucene42TermVectorsFormat.js";
import { Lucene46FieldInfosFormat } from "../lucene46/Lucene46FieldInfosFormat.js";
import { Lucene46SegmentInfoFormat } from "../lucene46/Lucene46SegmentInfoFormat.js";
import { Lucene49NormsFormat } from "../lucene49/Lucene49NormsFormat.js";
import { PerFieldDocValuesFormat } from "../perfield/PerFieldDocValuesFormat.js";

/**
 * Reader for the 4.10 file format.
 * @deprecated Only for reading old 4.10 segments
 */
export class Lucene410Codec extends Codec {
  private readonly fieldsFormat_: StoredFieldsFormat = new Lucene41StoredFieldsFormat();
  private readonly vectorsFormat_: TermVectorsFormat = new Lucene42TermVectorsFormat();
  private readonly fieldInfosFormat_: FieldInfosFormat = new Lucene46FieldInfosFormat();
  private readonly infosFormat_: SegmentInfoFormat = new Lucene46SegmentInfoFormat();
  private readonly liveDocsFormat_: LiveDocsFormat = new Lucene40LiveDocsFormat();
  private readonly compoundFormat_: CompoundFormat = new Lucene40CompoundFormat();
  private readonly normsFormat_: NormsFormat = new Lucene49NormsFormat();
  private readonly postingsFormat_: PostingsFormat;
  private defaultFormat_: PostingsFormat | null = null;
  private readonly docValuesFormat_: DocValuesFormat;
  private defaultDVFormat_: DocValuesFormat | null = null;

  /** Sole constructor. */
  constructor() {
    super("Lucene410");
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
    this.docValuesFormat_ = new (class extends PerFieldDocValuesFormat {
      constructor() {
        super();
      }
      getDocValuesFormatForField(field: string): DocValuesFormat {
        return codec.getDocValuesFormatForField(field);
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

  /** Resolved lazily: formats are registered by DefaultCodecs. */
  getDocValuesFormatForField(_field: string): DocValuesFormat {
    if (this.defaultDVFormat_ === null) this.defaultDVFormat_ = DocValuesFormat.forName("Lucene410");
    return this.defaultDVFormat_;
  }

  docValuesFormat(): DocValuesFormat {
    return this.docValuesFormat_;
  }

  normsFormat(): NormsFormat {
    return this.normsFormat_;
  }
}
