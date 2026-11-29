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

// Port of org.apache.lucene.codecs.Codec (Lucene 5.2.1).
//
// Deviation: SPI discovery (ServiceLoader / reloadCodecs(ClassLoader)) is replaced by explicit registration:
// {@link Codec.register}. The codecs shipped with this port are registered by importing codecs/DefaultCodecs.ts.

import { IllegalStateException, NullPointerException } from "../errors.js";
import { NamedSPILoader, type NamedSPI } from "../util/NamedSPILoader.js";
import type { CompoundFormat } from "./CompoundFormat.js";
import type { DocValuesFormat } from "./DocValuesFormat.js";
import type { FieldInfosFormat } from "./FieldInfosFormat.js";
import type { LiveDocsFormat } from "./LiveDocsFormat.js";
import type { NormsFormat } from "./NormsFormat.js";
import type { PostingsFormat } from "./PostingsFormat.js";
import type { SegmentInfoFormat } from "./SegmentInfoFormat.js";
import type { StoredFieldsFormat } from "./StoredFieldsFormat.js";
import type { TermVectorsFormat } from "./TermVectorsFormat.js";

const LOADER: NamedSPILoader<Codec> = new NamedSPILoader<Codec>("org.apache.lucene.codecs.Codec");
let defaultCodec: Codec | null = null;

/**
 * Encodes/decodes an inverted index segment.
 * <p>Note, when extending this class, the name ({@link getName}) is written into the index. In order for the
 * segment to be read, the name must resolve to your implementation via {@link forName}.
 */
export abstract class Codec implements NamedSPI {
  private readonly name: string;

  /** Creates a new codec. The name must be simple ASCII alphanumeric. */
  protected constructor(name: string) {
    NamedSPILoader.checkServiceName(name);
    this.name = name;
  }

  /** Returns this codec's name */
  getName(): string {
    return this.name;
  }

  /** Encodes/decodes postings */
  abstract postingsFormat(): PostingsFormat;

  /** Encodes/decodes docvalues */
  abstract docValuesFormat(): DocValuesFormat;

  /** Encodes/decodes stored fields */
  abstract storedFieldsFormat(): StoredFieldsFormat;

  /** Encodes/decodes term vectors */
  abstract termVectorsFormat(): TermVectorsFormat;

  /** Encodes/decodes field infos file */
  abstract fieldInfosFormat(): FieldInfosFormat;

  /** Encodes/decodes segment info file */
  abstract segmentInfoFormat(): SegmentInfoFormat;

  /** Encodes/decodes document normalization values */
  abstract normsFormat(): NormsFormat;

  /** Encodes/decodes live docs */
  abstract liveDocsFormat(): LiveDocsFormat;

  /** Encodes/decodes compound files */
  abstract compoundFormat(): CompoundFormat;

  /** Registers a codec so that {@link forName} finds it (replaces Java's SPI discovery). */
  static register(codec: Codec): void {
    if (codec === null || codec === undefined) throw new NullPointerException();
    LOADER.register(codec);
  }

  /** looks up a codec by name */
  static forName(name: string): Codec {
    return LOADER.lookup(name);
  }

  /** returns a list of all available codec names */
  static availableCodecs(): ReadonlySet<string> {
    return LOADER.availableServices();
  }

  /** expert: returns the default codec used for newly created {@link IndexWriterConfig}s. */
  static getDefault(): Codec {
    if (defaultCodec === null) {
      try {
        defaultCodec = LOADER.lookup("Lucene50");
      } catch {
        throw new IllegalStateException(
          "You tried to lookup the default Codec before all Codecs could be initialized. " +
            "Import codecs/DefaultCodecs.js first.",
        );
      }
    }
    return defaultCodec;
  }

  /** expert: sets the default codec used for newly created {@link IndexWriterConfig}s. */
  static setDefault(codec: Codec): void {
    if (codec === null || codec === undefined) throw new NullPointerException();
    defaultCodec = codec;
  }

  toString(): string {
    return this.name;
  }
}
