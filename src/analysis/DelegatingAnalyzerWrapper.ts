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

// Port of org.apache.lucene.analysis.DelegatingAnalyzerWrapper (Lucene 5.2.1).

import { type Analyzer, ReuseStrategy, type TokenStreamComponents } from "./Analyzer.js";
import { AnalyzerWrapper } from "./AnalyzerWrapper.js";

type Wrapper = { getWrappedAnalyzer(fieldName: string): Analyzer };

class DelegatingReuseStrategy extends ReuseStrategy {
  wrapper: Analyzer | null = null;
  private readonly fallbackStrategy: ReuseStrategy;

  constructor(fallbackStrategy: ReuseStrategy) {
    super();
    this.fallbackStrategy = fallbackStrategy;
  }

  getReusableComponents(analyzer: Analyzer, fieldName: string): TokenStreamComponents | null {
    if (analyzer === this.wrapper) {
      const wrappedAnalyzer = (this.wrapper as unknown as Wrapper).getWrappedAnalyzer(fieldName);
      return wrappedAnalyzer.getReuseStrategy().getReusableComponents(wrappedAnalyzer, fieldName);
    }
    return this.fallbackStrategy.getReusableComponents(analyzer, fieldName);
  }

  setReusableComponents(analyzer: Analyzer, fieldName: string, components: TokenStreamComponents): void {
    if (analyzer === this.wrapper) {
      const wrappedAnalyzer = (this.wrapper as unknown as Wrapper).getWrappedAnalyzer(fieldName);
      wrappedAnalyzer.getReuseStrategy().setReusableComponents(wrappedAnalyzer, fieldName, components);
    } else {
      this.fallbackStrategy.setReusableComponents(analyzer, fieldName, components);
    }
  }
}

/** An analyzer wrapper, that doesn't allow to wrap components or readers. By disallowing it, it means that this wrapper does not change the behavior of the wrapped analyzer; the reuse is delegated to the wrapped analyzer's strategy. */
export abstract class DelegatingAnalyzerWrapper extends AnalyzerWrapper {
  /** Constructs a new DelegatingAnalyzerWrapper, using the given strategy as fallback for analyzers other than this wrapper. */
  protected constructor(fallbackStrategy: ReuseStrategy) {
    super(new DelegatingReuseStrategy(fallbackStrategy));
    (this.getReuseStrategy() as DelegatingReuseStrategy).wrapper = this;
  }
}
