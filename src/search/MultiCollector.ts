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

// Port of org.apache.lucene.search.MultiCollector (Lucene 5.2.1).

import { IllegalArgumentException } from "../errors.js";
import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import type { Collector } from "./Collector.js";
import type { LeafCollector } from "./LeafCollector.js";
import { ScoreCachingWrappingScorer } from "./ScoreCachingWrappingScorer.js";
import type { Scorer } from "./Scorer.js";

/** A {@link Collector} which allows running a search with several {@link Collector}s. It offers a static {@link #wrap} method which accepts a list of collectors and wraps them with {@link MultiCollector}, while filtering out the <code>null</code> null ones. */
export class MultiCollector implements Collector {
  /** Wraps a list of {@link Collector}s with a {@link MultiCollector}. This method works as follows: <ul> <li>Filters out the <code>null</code> collectors, so they are not used during search time. <li>If the input contains 1 real collector (i.e. non-<code>null</code> ), it is returned. <li>Otherwise the method returns a {@link MultiCollector} which wraps the non-<code>null</code> ones. </ul> */
  static wrap(...collectors: Array<Collector | null>): Collector;
  static wrap(collectors: Iterable<Collector | null>): Collector;
  static wrap(...args: unknown[]): Collector {
    let collectors: Array<Collector | null>;
    if (args.length === 1 && args[0] !== null && typeof args[0] === "object" && Symbol.iterator in (args[0] as object)) {
      collectors = [...(args[0] as Iterable<Collector | null>)];
    } else {
      collectors = args as Array<Collector | null>;
    }
    const nonNull = collectors.filter((c): c is Collector => c !== null && c !== undefined);
    if (nonNull.length === 0) {
      throw new IllegalArgumentException("At least 1 collector must not be null");
    } else if (nonNull.length === 1) {
      // only one Collector - return it.
      return nonNull[0]!;
    } else {
      return new MultiCollector(nonNull);
    }
  }

  private readonly cacheScores: boolean;
  private readonly collectors: Collector[];

  private constructor(collectors: Collector[]) {
    this.collectors = collectors;
    let numNeedsScores = 0;
    for (const collector of collectors) {
      if (collector.needsScores()) {
        numNeedsScores += 1;
      }
    }
    this.cacheScores = numNeedsScores >= 2;
  }

  needsScores(): boolean {
    for (const collector of this.collectors) {
      if (collector.needsScores()) {
        return true;
      }
    }
    return false;
  }

  getLeafCollector(context: LeafReaderContext): LeafCollector {
    const leafCollectors: LeafCollector[] = [];
    for (let i = 0; i < this.collectors.length; ++i) {
      leafCollectors[i] = this.collectors[i]!.getLeafCollector(context);
    }
    return new MultiLeafCollector(leafCollectors, this.cacheScores);
  }
}

class MultiLeafCollector implements LeafCollector {
  private readonly cacheScores: boolean;
  private readonly collectors: LeafCollector[];

  constructor(collectors: LeafCollector[], cacheScores: boolean) {
    this.collectors = collectors;
    this.cacheScores = cacheScores;
  }

  setScorer(scorer: Scorer): void {
    if (this.cacheScores) {
      scorer = new ScoreCachingWrappingScorer(scorer);
    }
    for (const c of this.collectors) {
      c.setScorer(scorer);
    }
  }

  collect(doc: number): void {
    for (const c of this.collectors) {
      c.collect(doc);
    }
  }
}
