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

// Port of org.apache.lucene.analysis.util.WordlistLoader (Lucene 5.2.1).
// Deviations: BufferedReader is replaced by reading the whole Reader into a string and splitting it with readLine() semantics
// (\n, \r, \r\n); the InputStream/Charset based getLines is not ported; getStemDict stores plain strings.

import type { Reader } from "../../io/Reader.js";
import { CharArrayMap } from "./CharArrayMap.js";
import { CharArraySet } from "./CharArraySet.js";

const INITIAL_CAPACITY = 16;

/** Java's String.trim(): removes leading/trailing chars <= U+0020 */
function javaTrim(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && s.charCodeAt(a) <= 0x20) a++;
  while (b > a && s.charCodeAt(b - 1) <= 0x20) b--;
  return s.slice(a, b);
}

function readAll(reader: Reader): string {
  const buf = new Uint16Array(4096);
  let out = "";
  for (;;) {
    const n = reader.read(buf, 0, buf.length);
    if (n === -1) break;
    out += String.fromCharCode(...buf.subarray(0, n));
  }
  return out;
}

/** BufferedReader.readLine() semantics: lines end with \n, \r or \r\n; a trailing terminator doesn't produce an empty last line */
function readLines(reader: Reader): string[] {
  try {
    const text = readAll(reader);
    const lines: string[] = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 10 || c === 13) {
        lines.push(text.slice(start, i));
        if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
        start = i + 1;
      }
    }
    if (start < text.length) lines.push(text.slice(start));
    return lines;
  } finally {
    reader.close();
  }
}

/** Loader for text files that represent a list of stopwords. */
export const WordlistLoader = {
  /** Reads lines from a Reader and adds every line as an entry to a CharArraySet (omitting leading and trailing whitespace). */
  getWordSet(reader: Reader, commentOrResult?: string | CharArraySet, result?: CharArraySet): CharArraySet {
    if (commentOrResult instanceof CharArraySet) {
      for (const word of readLines(reader)) commentOrResult.add(javaTrim(word));
      return commentOrResult;
    }
    if (commentOrResult === undefined) return WordlistLoader.getWordSet(reader, new CharArraySet(INITIAL_CAPACITY, false));
    const res = result === undefined ? new CharArraySet(INITIAL_CAPACITY, false) : result;
    for (const word of readLines(reader)) {
      if (!word.startsWith(commentOrResult)) res.add(javaTrim(word));
    }
    return res;
  },

  /** Reads stopwords from a stopword list in Snowball format. */
  getSnowballWordSet(reader: Reader, result: CharArraySet = new CharArraySet(INITIAL_CAPACITY, false)): CharArraySet {
    for (let line of readLines(reader)) {
      const comment = line.indexOf("|");
      if (comment >= 0) line = line.substring(0, comment);
      for (const w of line.split(/\s+/)) if (w.length > 0) result.add(w);
    }
    return result;
  },

  /** Reads a stem dictionary. Each line contains: word\tstem (i.e. two tab separated words) */
  getStemDict(reader: Reader, result: CharArrayMap<string>): CharArrayMap<string> {
    for (const line of readLines(reader)) {
      const i = line.indexOf("\t");
      result.put(line.substring(0, i), line.substring(i + 1));
    }
    return result;
  },
};
