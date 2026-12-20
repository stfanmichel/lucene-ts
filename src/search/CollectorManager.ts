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

// Port of org.apache.lucene.search.CollectorManager (Lucene 5.2.1). Java interface -> TS interface.

import type { Collector } from "./Collector.js";

/**
 * A manager of collectors. This class is useful to parallelize execution of search requests and has two main methods:
 * newCollector() which returns a new collector, and reduce(Collection) which reduces the list of collectors to a
 * single result.
 */
export interface CollectorManager<C extends Collector, T> {
  /** Return a new {@link Collector}. */
  newCollector(): C;

  /** Reduce the results of individual collectors into a meaningful result. */
  reduce(collectors: readonly C[]): T;
}
