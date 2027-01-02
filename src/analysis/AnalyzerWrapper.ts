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

// Port of org.apache.lucene.analysis.AnalyzerWrapper (Lucene 5.2.1).
// Deviation: the protected createComponents/initReader of the wrapped Analyzer are reached through a cast (TS forbids protected access across instances).

import type { Reader } from "../io/Reader.js";
import { Analyzer, type ReuseStrategy, type TokenStreamComponents } from "./Analyzer.js";

type Internals = {
  createComponents(fieldName: string): TokenStreamComponents;
  initReader(fieldName: string, reader: Reader): Reader;
};

/** Extension to {@link Analyzer} suitable for Analyzers which wrap other Analyzers. */
export abstract class AnalyzerWrapper extends Analyzer {
  /** Creates a new AnalyzerWrapper with the given reuse strategy. */
  protected constructor(reuseStrategy: ReuseStrategy) {
    super(reuseStrategy);
  }

  /** Retrieves the wrapped Analyzer appropriate for analyzing the field with the given name */
  protected abstract getWrappedAnalyzer(fieldName: string): Analyzer;

  /** Wraps / alters the given TokenStreamComponents, taken from the wrapped Analyzer, to form new components. */
  protected wrapComponents(_fieldName: string, components: TokenStreamComponents): TokenStreamComponents {
    return components;
  }

  /** Wraps / alters the given Reader. */
  protected wrapReader(_fieldName: string, reader: Reader): Reader {
    return reader;
  }

  protected override createComponents(fieldName: string): TokenStreamComponents {
    return this.wrapComponents(fieldName, (this.getWrappedAnalyzer(fieldName) as unknown as Internals).createComponents(fieldName));
  }

  override getPositionIncrementGap(fieldName: string): number {
    return this.getWrappedAnalyzer(fieldName).getPositionIncrementGap(fieldName);
  }

  override getOffsetGap(fieldName: string): number {
    return this.getWrappedAnalyzer(fieldName).getOffsetGap(fieldName);
  }

  protected override initReader(fieldName: string, reader: Reader): Reader {
    return (this.getWrappedAnalyzer(fieldName) as unknown as Internals).initReader(fieldName, this.wrapReader(fieldName, reader));
  }
}
