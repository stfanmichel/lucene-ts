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

// Field.tokenStream(): expected values produced by Lucene Java 5.2.1 (see tools/golden, FT check).
import { test } from "node:test";
import assert from "node:assert/strict";
import { StandardAnalyzer } from "../src/analysis/standard/StandardAnalyzer.js";
import type { TokenStream } from "../src/analysis/TokenStream.js";
import { TermToBytesRefAttribute } from "../src/analysis/tokenattributes/TermToBytesRefAttribute.js";
import { PositionIncrementAttribute } from "../src/analysis/tokenattributes/PositionIncrementAttribute.js";
import { TypeAttribute } from "../src/analysis/tokenattributes/TypeAttribute.js";
import { OffsetAttribute } from "../src/analysis/tokenattributes/OffsetAttribute.js";
import { Field } from "../src/document/Field.js";
import { FieldType, FieldTypeNumericType } from "../src/document/FieldType.js";
import { TextField } from "../src/document/TextField.js";
import { StringField } from "../src/document/StringField.js";
import { StringReader } from "../src/io/StringReader.js";
import { IndexOptions } from "../src/index/IndexOptions.js";
import { BytesRef } from "../src/util/BytesRef.js";
import { JInteger, JLongBox, JFloatBox, JDoubleBox, type JavaNumber } from "../src/util/JavaNumber.js";

function dump(label: string, ts: TokenStream | null): string {
  const t = ts!.addAttribute(TermToBytesRefAttribute);
  const p = ts!.addAttribute(PositionIncrementAttribute);
  const ty = ts!.addAttribute(TypeAttribute);
  const o = ts!.addAttribute(OffsetAttribute);
  ts!.reset();
  let sb = label + ":";
  while (ts!.incrementToken()) {
    t.fillBytesRef();
    sb += ` [${t.getBytesRef().toString()}|${p.getPositionIncrement()}|${ty.type()}|${o.startOffset()}-${o.endOffset()}]`;
  }
  ts!.end();
  sb += ` end=${o.endOffset()}`;
  ts!.close();
  return sb;
}

function numType(nt: FieldTypeNumericType): FieldType {
  const ft = new FieldType();
  ft.setIndexOptions(IndexOptions.DOCS);
  ft.setTokenized(true);
  ft.setNumericType(nt);
  // IntField / FloatField use precisionStep 8 (32 bits), LongField / DoubleField 16
  ft.setNumericPrecisionStep(nt === FieldTypeNumericType.INT || nt === FieldTypeNumericType.FLOAT ? 8 : 16);
  ft.freeze();
  return ft;
}

class NumField extends Field {
  constructor(type: FieldType, value: JavaNumber) {
    super("f", type);
    this.fieldsData = value;
  }
}
function numField(t: FieldType, v: JavaNumber): Field {
  return new NumField(t, v);
}

const expected = [
  "int: [[60 8 0 7 44 40]|1|fullPrecNumeric|0-0] [[68 4 0 3 62]|0|lowerPrecNumeric|0-0] [[70 2 0 1]|0|lowerPrecNumeric|0-0] [[78 1 0]|0|lowerPrecNumeric|0-0] end=0",
  "long: [[20 0 7f 7f 7f 7f 5b 1a 3f 52 16]|1|fullPrecNumeric|0-0] [[30 1f 7f 7f 7f 76 66 4f]|0|lowerPrecNumeric|0-0] [[40 7 7f 7f 7f 7d]|0|lowerPrecNumeric|0-0] [[50 1 7f 7f]|0|lowerPrecNumeric|0-0] end=0",
  "float: [[60 c 2 40 0 0]|1|fullPrecNumeric|0-0] [[68 6 1 20 0]|0|lowerPrecNumeric|0-0] [[70 3 0 50]|0|lowerPrecNumeric|0-0] [[78 1 40]|0|lowerPrecNumeric|0-0] end=0",
  "double: [[20 0 40 f 7f 7f 7f 7f 7f 7f 7f]|1|fullPrecNumeric|0-0] [[30 10 3 7f 7f 7f 7f 7f]|0|lowerPrecNumeric|0-0] [[40 4 0 7f 7f 7f]|0|lowerPrecNumeric|0-0] [[50 1 0 1f]|0|lowerPrecNumeric|0-0] end=0",
  "string: [[48 65 6c 6c 6f 20 57 6f 72 6c 64]|1|word|0-11] end=11",
  "text: [[68 65 6c 6c 6f]|1|<ALPHANUM>|0-5] [[77 6f 72 6c 64]|2|<ALPHANUM>|10-15] end=15",
  "reader: [[71 75 69 63 6b]|1|<ALPHANUM>|0-5] [[62 72 6f 77 6e]|1|<ALPHANUM>|6-11] [[66 6f 78]|1|<ALPHANUM>|12-15] end=15",
  "bin: [[61 62 63]|1|word|0-0] end=0",
];

test("Field.tokenStream matches Lucene Java 5.2.1", () => {
  const an = new StandardAnalyzer();
  const bin = new FieldType();
  bin.setIndexOptions(IndexOptions.DOCS);
  bin.setTokenized(false);
  const got = [
    dump("int", numField(numType(FieldTypeNumericType.INT), new JInteger(123456)).tokenStream(an, null)),
    dump("long", numField(numType(FieldTypeNumericType.LONG), new JLongBox(-9876543210n)).tokenStream(an, null)),
    dump("float", numField(numType(FieldTypeNumericType.FLOAT), new JFloatBox(3.25)).tokenStream(an, null)),
    dump("double", numField(numType(FieldTypeNumericType.DOUBLE), new JDoubleBox(-0.5)).tokenStream(an, null)),
    dump("string", new StringField("f", "Hello World", Field.Store.NO).tokenStream(an, null)),
    dump("text", new TextField("f", "Hello The World", Field.Store.NO).tokenStream(an, null)),
    dump("reader", new TextField("f", new StringReader("Quick brown fox")).tokenStream(an, null)),
    dump("bin", new Field("f", new BytesRef(new TextEncoder().encode("abc"), 0, 3), bin).tokenStream(an, null)),
  ];
  assert.deepEqual(got, expected);
});

test("Field Reader/TokenStream constructor checks", () => {
  const stored = TextField.TYPE_STORED;
  assert.throws(() => new Field("f", new StringReader("x"), stored), /fields with a Reader value cannot be stored/);
  assert.throws(() => new Field("f", new StringReader("x"), StringField.TYPE_NOT_STORED), /non-tokenized fields must use String values/);
  const f = new TextField("f", new StringReader("x"));
  assert.ok(f.readerValue() !== null);
  assert.equal(f.stringValue(), null);
  f.setReaderValue(new StringReader("y"));
  assert.throws(() => new TextField("g", "s", Field.Store.NO).setReaderValue(new StringReader("z")), /cannot change value type from String to Reader/);
});
