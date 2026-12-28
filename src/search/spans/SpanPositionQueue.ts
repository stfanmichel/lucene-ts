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

// Port of org.apache.lucene.search.spans.SpanPositionQueue (Lucene 5.2.1).

import { PriorityQueue } from "../../util/PriorityQueue.js";
import type { Spans } from "./Spans.js";

/** Queue of Spans ordered by (start position, end position). */
export class SpanPositionQueue extends PriorityQueue<Spans> {
  constructor(maxSize: number) {
    super(maxSize, false); // do not prepopulate
  }

  protected lessThan(s1: Spans, s2: Spans): boolean {
    const start1 = s1.startPosition();
    const start2 = s2.startPosition();
    return start1 < start2 ? true : start1 === start2 ? s1.endPosition() < s2.endPosition() : false;
  }
}
