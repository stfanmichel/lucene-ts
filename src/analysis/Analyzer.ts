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

// Port of org.apache.lucene.analysis.Analyzer (Lucene 5.2.1).
// Deviations: the nested classes TokenStreamComponents / ReuseStrategy are module-level classes re-exposed as statics of Analyzer;
// tokenStream(fieldName, Reader | string) is a single method dispatching on the argument type.

import type { Closeable } from "../io/Closeable.js";
import type { Reader } from "../io/Reader.js";
import { AlreadyClosedException } from "../store/AlreadyClosedException.js";
import { CloseableThreadLocal } from "../util/CloseableThreadLocal.js";
import { Version } from "../util/Version.js";
import { ReusableStringReader } from "./ReusableStringReader.js";
import type { TokenStream } from "./TokenStream.js";
import type { Tokenizer } from "./Tokenizer.js";

/** This class encapsulates the outer components of a token stream. It provides access to the source ({@link Tokenizer}) and the outer end (sink), an instance of {@link TokenFilter} which also serves as the {@link TokenStream} returned by {@link Analyzer#tokenStream(String, Reader)}. */
export class TokenStreamComponents {
  /** Original source of the tokens. */
  protected readonly source: Tokenizer;
  /** Sink tokenstream, such as the outer tokenfilter decorating the chain. This can be the source if there are no filters. */
  protected readonly sink: TokenStream;

  /** Internal cache only used by {@link Analyzer#tokenStream(String, String)}. */
  reusableStringReader: ReusableStringReader | null = null;

  /** Creates a new {@link TokenStreamComponents} instance. */
  constructor(source: Tokenizer, result?: TokenStream) {
    this.source = source;
    this.sink = result === undefined ? source : result;
  }

  /** Resets the encapsulated components with the given reader. If the components cannot be reset, an Exception should be thrown. */
  protected setReader(reader: Reader): void {
    this.source.setReader(reader);
  }

  /** @internal visible to Analyzer */
  doSetReader(reader: Reader): void {
    this.setReader(reader);
  }

  /** Returns the sink {@link TokenStream} */
  getTokenStream(): TokenStream {
    return this.sink;
  }

  /** Returns the component's {@link Tokenizer} */
  getTokenizer(): Tokenizer {
    return this.source;
  }
}

/** Strategy defining how TokenStreamComponents are reused per call to {@link Analyzer#tokenStream(String, java.io.Reader)}. */
export abstract class ReuseStrategy {
  /** Gets the reusable TokenStreamComponents for the field with the given name. */
  abstract getReusableComponents(analyzer: Analyzer, fieldName: string): TokenStreamComponents | null;

  /** Stores the given TokenStreamComponents as the reusable components for the field with the give name. */
  abstract setReusableComponents(analyzer: Analyzer, fieldName: string, components: TokenStreamComponents): void;

  /** Returns the currently stored value. */
  protected getStoredValue(analyzer: Analyzer): unknown {
    if (analyzer.storedValue === null) {
      throw new AlreadyClosedException("this Analyzer is closed");
    }
    return analyzer.storedValue.get();
  }

  /** Sets the stored value. */
  protected setStoredValue(analyzer: Analyzer, storedValue: unknown): void {
    if (analyzer.storedValue === null) {
      throw new AlreadyClosedException("this Analyzer is closed");
    }
    analyzer.storedValue.set(storedValue);
  }
}

/** A predefined {@link ReuseStrategy} that reuses the same components for every field. */
const GLOBAL_REUSE_STRATEGY: ReuseStrategy = new (class extends ReuseStrategy {
  getReusableComponents(analyzer: Analyzer, _fieldName: string): TokenStreamComponents | null {
    return this.getStoredValue(analyzer) as TokenStreamComponents | null;
  }

  setReusableComponents(analyzer: Analyzer, _fieldName: string, components: TokenStreamComponents): void {
    this.setStoredValue(analyzer, components);
  }
})();

/** A predefined {@link ReuseStrategy} that reuses components per-field by maintaining a Map of TokenStreamComponent per field name. */
const PER_FIELD_REUSE_STRATEGY: ReuseStrategy = new (class extends ReuseStrategy {
  getReusableComponents(analyzer: Analyzer, fieldName: string): TokenStreamComponents | null {
    const componentsPerField = this.getStoredValue(analyzer) as Map<string, TokenStreamComponents> | null;
    return componentsPerField !== null ? (componentsPerField.get(fieldName) ?? null) : null;
  }

  setReusableComponents(analyzer: Analyzer, fieldName: string, components: TokenStreamComponents): void {
    let componentsPerField = this.getStoredValue(analyzer) as Map<string, TokenStreamComponents> | null;
    if (componentsPerField === null) {
      componentsPerField = new Map();
      this.setStoredValue(analyzer, componentsPerField);
    }
    componentsPerField.set(fieldName, components);
  }
})();

/** An Analyzer builds TokenStreams, which analyze text. It thus represents a policy for extracting index terms from text. */
export abstract class Analyzer implements Closeable {
  static readonly TokenStreamComponents = TokenStreamComponents;
  static readonly ReuseStrategy = ReuseStrategy;
  static readonly GLOBAL_REUSE_STRATEGY = GLOBAL_REUSE_STRATEGY;
  static readonly PER_FIELD_REUSE_STRATEGY = PER_FIELD_REUSE_STRATEGY;

  private readonly reuseStrategy: ReuseStrategy;

  // non final as it gets nulled if closed; pkg private for access by ReuseStrategy's final helper methods:
  /** @internal */
  storedValue: CloseableThreadLocal<unknown> | null = new CloseableThreadLocal<unknown>();

  private version: Version = Version.LATEST;

  /** Create a new Analyzer, reusing the same set of components per-thread across calls to {@link #tokenStream(String, Reader)}. */
  constructor(reuseStrategy: ReuseStrategy = GLOBAL_REUSE_STRATEGY) {
    this.reuseStrategy = reuseStrategy;
  }

  /** Creates a new {@link TokenStreamComponents} instance for this analyzer. */
  protected abstract createComponents(fieldName: string): TokenStreamComponents;

  /** Returns a TokenStream suitable for <code>fieldName</code>, tokenizing the contents of <code>reader</code> (or of the string <code>text</code>). */
  tokenStream(fieldName: string, readerOrText: Reader | string): TokenStream {
    let components = this.reuseStrategy.getReusableComponents(this, fieldName);
    if (typeof readerOrText === "string") {
      const strReader = components === null || components.reusableStringReader === null ? new ReusableStringReader() : components.reusableStringReader;
      strReader.setValue(readerOrText);
      const r = this.initReader(fieldName, strReader);
      if (components === null) {
        components = this.createComponents(fieldName);
        this.reuseStrategy.setReusableComponents(this, fieldName, components);
      }
      components.doSetReader(r);
      components.reusableStringReader = strReader;
      return components.getTokenStream();
    }
    const r = this.initReader(fieldName, readerOrText);
    if (components === null) {
      components = this.createComponents(fieldName);
      this.reuseStrategy.setReusableComponents(this, fieldName, components);
    }
    components.doSetReader(r);
    return components.getTokenStream();
  }

  /** Override this if you want to add a CharFilter chain. */
  protected initReader(_fieldName: string, reader: Reader): Reader {
    return reader;
  }

  /** Invoked before indexing a IndexableField instance if terms have already been added to that field. */
  getPositionIncrementGap(_fieldName: string): number {
    return 0;
  }

  /** Just like {@link #getPositionIncrementGap}, except for Token offsets instead. */
  getOffsetGap(_fieldName: string): number {
    return 1;
  }

  /** Returns the used {@link ReuseStrategy}. */
  getReuseStrategy(): ReuseStrategy {
    return this.reuseStrategy;
  }

  /** Set the version of Lucene this analyzer should mimic the behavior for for analysis. */
  setVersion(v: Version): void {
    this.version = v; // TODO: make write once?
  }

  /** Return the version of Lucene this analyzer will mimic the behavior of for analysis. */
  getVersion(): Version {
    return this.version;
  }

  /** Frees persistent resources used by this Analyzer */
  close(): void {
    if (this.storedValue !== null) {
      this.storedValue.close();
      this.storedValue = null;
    }
  }
}

