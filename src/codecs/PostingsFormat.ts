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

// Port of org.apache.lucene.codecs.PostingsFormat (Lucene 5.2.1) -- PARTIAL.
//
// The name registry and fieldsProducer are real; the write-side fieldsConsumer is not ported (read-first).
// Deviation: SPI discovery is replaced by explicit registration (see codecs/DefaultCodecs.ts).

import { IllegalStateException } from "../errors.js";
import type { SegmentReadState } from "../index/SegmentReadState.js";
import type { FieldsProducer } from "./FieldsProducer.js";
import { NamedSPILoader, type NamedSPI } from "../util/NamedSPILoader.js";

const LOADER: NamedSPILoader<PostingsFormat> = new NamedSPILoader<PostingsFormat>("org.apache.lucene.codecs.PostingsFormat");

/** Encodes/decodes postings. A PostingsFormat is a named service. */
export abstract class PostingsFormat implements NamedSPI {
  private readonly name: string;

  /** Creates a new PostingsFormat with the given name. */
  protected constructor(name: string) {
    NamedSPILoader.checkServiceName(name);
    this.name = name;
  }

  /** Returns this format's name. */
  getName(): string {
    return this.name;
  }

  /** Reads a segment. NOTE: by the time this call returns, it must hold open any files it will need to use; else, those files may be deleted. */
  abstract fieldsProducer(state: SegmentReadState): FieldsProducer;

  toString(): string {
    return "PostingsFormat(name=" + this.name + ")";
  }

  /** Registers a format so that {@link forName} finds it (replaces Java's SPI discovery). */
  static register(format: PostingsFormat): void {
    LOADER.register(format);
  }

  /** looks up a format by name */
  static forName(name: string): PostingsFormat {
    if (LOADER === undefined) {
      throw new IllegalStateException("You tried to lookup a PostingsFormat by name before all formats could be initialized.");
    }
    return LOADER.lookup(name);
  }

  /** returns a list of all available format names */
  static availablePostingsFormats(): ReadonlySet<string> {
    return LOADER.availableServices();
  }
}
