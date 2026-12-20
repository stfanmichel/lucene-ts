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

// Port of org.apache.lucene.search.Explanation (Lucene 5.2.1).

import { NullPointerException } from "../errors.js";
import { floatToString } from "../util/JavaNumbers.js";

/** Expert: Describes the score computation for document and query. */
export class Explanation {
  /** Create a new explanation for a match. */
  static match(value: number, description: string, ...details: Explanation[]): Explanation;
  static match(value: number, description: string, details: readonly Explanation[]): Explanation;
  static match(value: number, description: string, ...rest: unknown[]): Explanation {
    return new Explanation(true, value, description, Explanation.flatten(rest));
  }

  /** Create a new explanation for a failed match. */
  static noMatch(description: string, ...details: Explanation[]): Explanation;
  static noMatch(description: string, details: readonly Explanation[]): Explanation;
  static noMatch(description: string, ...rest: unknown[]): Explanation {
    return new Explanation(false, 0, description, Explanation.flatten(rest));
  }

  private static flatten(rest: unknown[]): Explanation[] {
    return rest.length === 1 && Array.isArray(rest[0]) ? [...(rest[0] as Explanation[])] : (rest as Explanation[]);
  }

  private readonly match_: boolean; // whether the document matched
  private readonly value: number; // the value of this node (float)
  private readonly description: string; // what it represents
  private readonly details: readonly Explanation[]; // sub-explanations

  private constructor(match: boolean, value: number, description: string, details: readonly Explanation[]) {
    this.match_ = match;
    this.value = Math.fround(value);
    if (description === null || description === undefined) throw new NullPointerException();
    this.description = description;
    this.details = [...details];
    for (const detail of details) {
      if (detail === null || detail === undefined) throw new NullPointerException();
    }
  }

  /** Indicates whether or not this Explanation models a match. */
  isMatch(): boolean {
    return this.match_;
  }

  /** The value assigned to this explanation node. */
  getValue(): number {
    return this.value;
  }

  /** A description of this explanation node. */
  getDescription(): string {
    return this.description;
  }

  /** A short one line summary which should contain all high level information about this Explanation, without the "Details" */
  private getSummary(): string {
    return floatToString(this.getValue()) + " = " + this.getDescription();
  }

  /** The sub-nodes of this explanation node. */
  getDetails(): Explanation[] {
    return [...this.details];
  }

  /** Render an explanation as text. */
  toString(depth: number = 0): string {
    let buffer = "";
    for (let i = 0; i < depth; i++) {
      buffer += "  ";
    }
    buffer += this.getSummary();
    buffer += "\n";

    for (const detail of this.details) {
      buffer += detail.toString(depth + 1);
    }

    return buffer;
  }

  /** Render an explanation as HTML. */
  toHtml(): string {
    let buffer = "<ul>\n";

    buffer += "<li>";
    buffer += this.getSummary();
    buffer += "<br />\n";

    for (const detail of this.details) {
      buffer += detail.toHtml();
    }

    buffer += "</li>\n";
    buffer += "</ul>\n";

    return buffer;
  }
}
