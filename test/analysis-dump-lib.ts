/**
 * TypeScript mirror of tools/golden/org/apache/lucene/analysis/GoldenAnalysis.java (token dumps of the analysis chain).
 */
import { readFileSync } from "node:fs";
import { Analyzer } from "../src/analysis/Analyzer.js";
import { SimpleAnalyzer } from "../src/analysis/core/SimpleAnalyzer.js";
import { KeywordAnalyzer } from "../src/analysis/core/KeywordAnalyzer.js";
import { StopAnalyzer } from "../src/analysis/core/StopAnalyzer.js";
import { WhitespaceAnalyzer } from "../src/analysis/core/WhitespaceAnalyzer.js";
import { StandardAnalyzer } from "../src/analysis/standard/StandardAnalyzer.js";
import { CharTermAttribute } from "../src/analysis/tokenattributes/CharTermAttribute.js";
import { OffsetAttribute } from "../src/analysis/tokenattributes/OffsetAttribute.js";
import { PositionIncrementAttribute } from "../src/analysis/tokenattributes/PositionIncrementAttribute.js";
import { PositionLengthAttribute } from "../src/analysis/tokenattributes/PositionLengthAttribute.js";
import { TypeAttribute } from "../src/analysis/tokenattributes/TypeAttribute.js";
import { CharArrayMap } from "../src/analysis/util/CharArrayMap.js";
import { CharArraySet } from "../src/analysis/util/CharArraySet.js";

export function loadTexts(): string[] {
  const raw = readFileSync(new URL("./fixtures/analysis-texts.b64", import.meta.url), "utf8");
  const lines = raw.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines.map((l) => {
    const b = Buffer.from(l, "base64");
    let s = "";
    for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i]! | (b[i + 1]! << 8));
    return s;
  });
}

export function dumpTokens(a: Analyzer, text: string): string {
  let sb = "";
  const ts = a.tokenStream("f", text);
  try {
    const t = ts.addAttribute(CharTermAttribute);
    const o = ts.addAttribute(OffsetAttribute);
    const p = ts.addAttribute(PositionIncrementAttribute);
    const pl = ts.addAttribute(PositionLengthAttribute);
    const ty = ts.addAttribute(TypeAttribute);
    ts.reset();
    while (ts.incrementToken()) {
      sb += `${t.toString()}\t${o.startOffset()}\t${o.endOffset()}\t${p.getPositionIncrement()}\t${pl.getPositionLength()}\t${ty.type()}\n`;
    }
    ts.end();
    sb += `END\t${o.startOffset()}\t${o.endOffset()}\t${p.getPositionIncrement()}\n`;
  } finally {
    ts.close();
  }
  return sb;
}

export function analysisDump(): Record<string, string> {
  const texts = loadTexts();
  const out: Record<string, string> = {};
  const small = new StandardAnalyzer();
  small.setMaxTokenLength(5);
  const analyzers: [string, Analyzer][] = [
    ["standard", new StandardAnalyzer()],
    ["standard5", small],
    ["standardNoStop", new StandardAnalyzer(CharArraySet.EMPTY_SET)],
    ["stop", new StopAnalyzer()],
    ["simple", new SimpleAnalyzer()],
    ["whitespace", new WhitespaceAnalyzer()],
    ["keyword", new KeywordAnalyzer()],
  ];
  for (const [name, a] of analyzers) {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < texts.length; i++) {
        if (pass === 1 && i % 3 !== 0) continue;
        let val: string;
        try {
          val = dumpTokens(a, texts[i]!);
        } catch (e) {
          val = "ERROR " + e;
        }
        out[`${name}|${pass}|${i}`] = val;
      }
    }
  }
  const cs = new CharArraySet(4, true);
  for (const w of ["Zeta", "alpha", "BETA", "gamma", "Delta", "epsilon", "ÉCOLE", "straße", "İ", "x1", "x2", "x3", "x4", "x5", "x6", "x7", "x8", "x9"]) cs.add(w);
  out["set|ci"] = cs.toString() + "|" + cs.size() + "|" + cs.contains("zeta") + cs.contains("école") + cs.contains("i") + cs.contains("nope");
  const cs2 = new CharArraySet(4, false);
  for (const w of ["Zeta", "alpha", "BETA", "gamma"]) cs2.add(w);
  out["set|cs"] = cs2.toString() + "|" + cs2.size() + "|" + cs2.contains("zeta") + cs2.contains("Zeta") + cs2.add("alpha") + cs2.add("new");
  out["set|stop"] = StopAnalyzer.ENGLISH_STOP_WORDS_SET.toString();
  const cm = new CharArrayMap<number>(2, true);
  for (let i = 0; i < 20; i++) cm.put("Key" + i, i);
  out["map"] = cm.toString() + "|" + cm.get("KEY7") + "|" + cm.get("key20") + "|" + cm.size();
  return out;
}
