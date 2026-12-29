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

// Port of org.apache.lucene.search.SortRescorer (Lucene 5.2.1).

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { lassert } from "../util/assertions.js";
import { Explanation } from "./Explanation.js";
import { FakeScorer } from "./FakeScorer.js";
import type { FieldDoc } from "./FieldDoc.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import type { LeafCollector } from "./LeafCollector.js";
import { Rescorer } from "./Rescorer.js";
import { ScoreDoc } from "./ScoreDoc.js";
import { Double, Float } from "../util/JavaNumbers.js";
import type { Sort } from "./Sort.js";
import { SortFieldType } from "./SortField.js";
import type { SortField } from "./SortField.js";
import { TopDocs } from "./TopDocs.js";
import { TopFieldCollector } from "./TopFieldCollector.js";

/** String concatenation of a boxed Java value (Float/Double print like Java). */
function javaValueString(sf: SortField, v: unknown): string {
  if (typeof v === "number") {
    if (sf.getType() === SortFieldType.FLOAT || sf.getType() === SortFieldType.SCORE) return Float.toString(v);
    if (sf.getType() === SortFieldType.DOUBLE) return Double.toString(v);
  }
  return String(v);
}

/** A {@link Rescorer} that re-sorts according to a provided Sort. */
export class SortRescorer extends Rescorer {
  private readonly sort: Sort;

  /** Sole constructor. */
  constructor(sort: Sort) {
    super();
    this.sort = sort;
  }

  rescore(searcher: IndexSearcher, firstPassTopDocs: TopDocs, topN: number): TopDocs {
    // Copy ScoreDoc[] and sort by ascending docID:
    const hits = firstPassTopDocs.scoreDocs.slice();
    hits.sort((a, b) => a.doc - b.doc);

    const leaves: LeafReaderContext[] = [...searcher.getIndexReader().leaves()];

    const collector = TopFieldCollector.create(this.sort, topN, true, true, true);

    // Now merge sort docIDs from hits, with reader's leaves:
    let hitUpto = 0;
    let readerUpto = -1;
    let endDoc = 0;
    let docBase = 0;

    let leafCollector: LeafCollector | null = null;
    const fakeScorer = new FakeScorer();

    while (hitUpto < hits.length) {
      const hit = hits[hitUpto]!;
      const docID = hit.doc;
      let readerContext: LeafReaderContext | null = null;
      while (docID >= endDoc) {
        readerUpto++;
        readerContext = leaves[readerUpto]!;
        endDoc = readerContext.docBase + readerContext.reader().maxDoc();
      }

      if (readerContext !== null) {
        // We advanced to another segment:
        leafCollector = collector.getLeafCollector(readerContext);
        leafCollector.setScorer(fakeScorer);
        docBase = readerContext.docBase;
      }

      fakeScorer.score_ = hit.score;
      fakeScorer.doc = docID - docBase;

      leafCollector!.collect(fakeScorer.doc);

      hitUpto++;
    }

    return collector.topDocs();
  }

  explain(searcher: IndexSearcher, firstPassExplanation: Explanation, docID: number): Explanation {
    const oneHit = new TopDocs(1, [new ScoreDoc(docID, firstPassExplanation.getValue())]);
    const hits = this.rescore(searcher, oneHit, 1);
    lassert(() => hits.totalHits === 1);

    const subs: Explanation[] = [];

    // Add First pass:
    const first = Explanation.match(firstPassExplanation.getValue(), "first pass score", firstPassExplanation);
    subs.push(first);

    const fieldDoc = hits.scoreDocs[0] as FieldDoc;

    // Add sort values:
    const sortFields = this.sort.getSort();
    for (let i = 0; i < sortFields.length; i++) {
      subs.push(Explanation.match(0, "sort field " + sortFields[i]!.toString() + " value=" + javaValueString(sortFields[i]!, fieldDoc.fields![i])));
    }

    return Explanation.match(0, "sort field values for sort=" + this.sort.toString(), subs);
  }
}
