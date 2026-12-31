/**
 * TypeScript mirror of tools/golden/org/apache/lucene/queryparser/GoldenQP.java (parse results of the classic query parser).
 */
import { readFileSync } from "node:fs";
import { KeywordAnalyzer } from "../src/analysis/core/KeywordAnalyzer.js";
import { SimpleAnalyzer } from "../src/analysis/core/SimpleAnalyzer.js";
import { WhitespaceAnalyzer } from "../src/analysis/core/WhitespaceAnalyzer.js";
import { StandardAnalyzer } from "../src/analysis/standard/StandardAnalyzer.js";
import { CharArraySet } from "../src/analysis/util/CharArraySet.js";
import { DateTools } from "../src/document/DateTools.js";
import { Occur } from "../src/search/BooleanClause.js";
import { MultiFieldQueryParser } from "../src/queryparser/classic/MultiFieldQueryParser.js";
import { Operator } from "../src/queryparser/classic/QueryParserBase.js";
import { QueryParser } from "../src/queryparser/classic/QueryParser.js";
import { floatToString } from "../src/util/JavaNumbers.js";

export function loadQueries(): string[] {
  const lines = readFileSync(new URL("./fixtures/queryparser-queries.txt", import.meta.url), "utf8").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function run(qp: QueryParser, q: string): string {
  try {
    const query = qp.parse(q);
    return query.constructor.name + "|" + query.toString("body") + "|" + floatToString(query.getBoost());
  } catch (t: any) {
    return "ERR|" + t.constructor.name + "|" + t.message;
  }
}

export function qpDump(): Record<string, string> {
  const queries = loadQueries();
  const parsers: [string, QueryParser][] = [];
  parsers.push(["std", new QueryParser("body", new StandardAnalyzer())]);
  const and = new QueryParser("body", new StandardAnalyzer());
  and.setDefaultOperator(Operator.AND);
  parsers.push(["and", and]);
  const lead = new QueryParser("body", new StandardAnalyzer(CharArraySet.EMPTY_SET));
  lead.setAllowLeadingWildcard(true);
  lead.setLowercaseExpandedTerms(false);
  parsers.push(["lead", lead]);
  const auto = new QueryParser("body", new WhitespaceAnalyzer());
  auto.setAutoGeneratePhraseQueries(true);
  auto.setPhraseSlop(2);
  auto.setFuzzyPrefixLength(1);
  auto.setFuzzyMinSim(1);
  parsers.push(["auto", auto]);
  const an = new QueryParser("body", new SimpleAnalyzer());
  an.setAnalyzeRangeTerms(true);
  parsers.push(["analyzeRange", an]);
  const dates = new QueryParser("body", new StandardAnalyzer());
  dates.setDateResolution(DateTools.Resolution.DAY);
  dates.setDateResolution("title", DateTools.Resolution.YEAR);
  dates.setTimeZone("UTC");
  parsers.push(["dates", dates]);
  parsers.push(["keyword", new QueryParser("body", new KeywordAnalyzer())]);
  parsers.push(["multi", new MultiFieldQueryParser(["title", "body"], new StandardAnalyzer(), new Map([["title", 2]]))]);
  const multiAnd = new MultiFieldQueryParser(["title", "body", "tags"], new SimpleAnalyzer());
  multiAnd.setDefaultOperator(Operator.AND);
  parsers.push(["multiAnd", multiAnd]);

  const out: Record<string, string> = {};
  for (const [name, qp] of parsers) {
    for (let i = 0; i < queries.length; i++) out[`${name}|${i}`] = run(qp, queries[i]!);
  }
  out["escape"] = QueryParser.escape('a+b-c&&d||e!f(g)h{i}j[k]l^m"n~o*p?q:r\\s/t u');
  const fields = ["title", "body"];
  const mq = ["foo bar", "baz*"];
  const tryStr = (f: () => unknown): string => {
    try {
      return String(f());
    } catch (t) {
      return "ERR " + t;
    }
  };
  const r1 = tryStr(() => MultiFieldQueryParser.parse(mq, fields, new StandardAnalyzer()));
  const r2 = tryStr(() => MultiFieldQueryParser.parse("foo bar", fields, [Occur.MUST, Occur.MUST_NOT], new StandardAnalyzer()));
  const r3 = tryStr(() => MultiFieldQueryParser.parse(mq, fields, [Occur.SHOULD, Occur.MUST], new StandardAnalyzer()));
  out["multiStatic"] = r1 + "|" + r2 + "|" + r3;
  return out;
}
