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

// Port of org.apache.lucene.search.QueryRescorer (Lucene 5.2.1).
// Deviation: Explanation text "using " + getClass() prints the Java class name; subclasses may set a static `javaClassName`,
// the anonymous class used by the static rescore() reports "class org.apache.lucene.search.QueryRescorer$1" like Java.

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { lassert } from "../util/assertions.js";
import { Explanation } from "./Explanation.js";
import type { IndexSearcher } from "./IndexSearcher.js";
import type { Query } from "./Query.js";
import { Rescorer } from "./Rescorer.js";
import type { Scorer } from "./Scorer.js";
import { TopDocs } from "./TopDocs.js";

/** A {@link Rescorer} that uses a provided Query to assign scores to the first-pass hits. */
export abstract class QueryRescorer extends Rescorer {
  private readonly query: Query;

  /** Sole constructor, passing the 2nd pass query to assign scores to the 1st pass hits. */
  constructor(query: Query) {
    super();
    this.query = query;
  }

  /** Implement this in a subclass to combine the first pass and second pass scores. If secondPassMatches is false then the second pass query failed to match a hit from the first pass query, and you should ignore the secondPassScore. */
  protected abstract combine(firstPassScore: number, secondPassMatches: boolean, secondPassScore: number): number;

  rescore(searcher: IndexSearcher, firstPassTopDocs: TopDocs, topN: number): TopDocs {
    let hits = firstPassTopDocs.scoreDocs.slice();
    hits.sort((a, b) => a.doc - b.doc);

    const leaves: LeafReaderContext[] = [...searcher.getIndexReader().leaves()];

    const weight = searcher.createNormalizedWeight(this.query, true);

    // Now merge sort docIDs from hits, with reader's leaves:
    let hitUpto = 0;
    let readerUpto = -1;
    let endDoc = 0;
    let docBase = 0;
    let scorer: Scorer | null = null;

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
        docBase = readerContext.docBase;
        scorer = weight.scorer(readerContext, null);
      }

      if (scorer !== null) {
        const targetDoc = docID - docBase;
        let actualDoc = scorer.docID();
        if (actualDoc < targetDoc) {
          actualDoc = scorer.advance(targetDoc);
        }

        if (actualDoc === targetDoc) {
          // Query did match this doc:
          hit.score = this.combine(hit.score, true, scorer.score());
        } else {
          // Query did not match this doc:
          lassert(() => actualDoc > targetDoc);
          hit.score = this.combine(hit.score, false, 0);
        }
      } else {
        // Query did not match this doc:
        hit.score = this.combine(hit.score, false, 0);
      }

      hitUpto++;
    }

    // Sort by score descending, then docID ascending:
    hits.sort((a, b) => {
      if (a.score > b.score) {
        return -1;
      } else if (a.score < b.score) {
        return 1;
      } else {
        // This subtraction can't overflow int because docIDs are >= 0:
        return a.doc - b.doc;
      }
    });

    if (topN < hits.length) {
      hits = hits.slice(0, topN);
    }

    return new TopDocs(firstPassTopDocs.totalHits, hits, hits[0]!.score);
  }

  explain(searcher: IndexSearcher, firstPassExplanation: Explanation, docID: number): Explanation {
    const secondPassExplanation = searcher.explain(this.query, docID);

    const secondPassScore: number | null = secondPassExplanation.isMatch() ? secondPassExplanation.getValue() : null;

    let score: number;
    if (secondPassScore === null) {
      score = this.combine(firstPassExplanation.getValue(), false, 0);
    } else {
      score = this.combine(firstPassExplanation.getValue(), true, secondPassScore);
    }

    const first = Explanation.match(firstPassExplanation.getValue(), "first pass score", firstPassExplanation);

    let second: Explanation;
    if (secondPassScore === null) {
      second = Explanation.noMatch("no second pass score");
    } else {
      second = Explanation.match(secondPassScore, "second pass score", secondPassExplanation);
    }

    return Explanation.match(score, "combined first and second pass score using " + javaClassString(this), first, second);
  }

  /** Sugar API, calling {#rescore} using a simple linear combination of firstPassScore + weight * secondPassScore */
  static rescore(searcher: IndexSearcher, topDocs: TopDocs, query: Query, weight: number, topN: number): TopDocs {
    return new LinearQueryRescorer(query, weight).rescore(searcher, topDocs, topN);
  }
}

/** Java prints getClass() as "class <fully.qualified.Name>". */
function javaClassString(o: object): string {
  const c = o.constructor as { javaClassName?: string; name: string };
  return "class " + (c.javaClassName ?? "org.apache.lucene.search." + c.name);
}

class LinearQueryRescorer extends QueryRescorer {
  static readonly javaClassName = "org.apache.lucene.search.QueryRescorer$1";
  private readonly weightD: number;

  constructor(query: Query, weight: number) {
    super(query);
    this.weightD = weight;
  }

  protected combine(firstPassScore: number, secondPassMatches: boolean, secondPassScore: number): number {
    let score = firstPassScore;
    if (secondPassMatches) {
      // float += double * float: computed in double then narrowed
      score = Math.fround(score + this.weightD * secondPassScore);
    }
    return score;
  }
}
