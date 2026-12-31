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
// Port of org.apache.lucene.search.MaxNonCompetitiveBoostAttribute + Impl (Lucene 5.2.1).
// Deviation: attributes are keyed by class in this port's AttributeSource, so the interface and its Impl are one class.

import type { BytesRef } from "../util/BytesRef.js";
import { AttributeImpl } from "../util/AttributeSource.js";

/** Add this {@link Attribute} to a fresh {@link AttributeSource} before calling {@link MultiTermQuery#getTermsEnum}. {@link FuzzyQuery} is using this to control its internal behaviour to only return competitive terms. */
export class MaxNonCompetitiveBoostAttribute extends AttributeImpl {
  private maxNonCompetitiveBoost = Number.NEGATIVE_INFINITY;
  private competitiveTerm: BytesRef | null = null;

  /** This is the maximum boost that would not be competitive. */
  setMaxNonCompetitiveBoost(maxNonCompetitiveBoost: number): void {
    this.maxNonCompetitiveBoost = Math.fround(maxNonCompetitiveBoost);
  }

  /** This is the maximum boost that would not be competitive. Default is negative infinity, which means every term is competitive. */
  getMaxNonCompetitiveBoost(): number {
    return this.maxNonCompetitiveBoost;
  }

  /** This is the term or <code>null</code> of the term that triggered the boost change. */
  setCompetitiveTerm(competitiveTerm: BytesRef | null): void {
    this.competitiveTerm = competitiveTerm;
  }

  /** This is the term or <code>null</code> of the term that triggered the boost change. */
  getCompetitiveTerm(): BytesRef | null {
    return this.competitiveTerm;
  }

  copyTo(target: AttributeImpl): void {
    const t = target as MaxNonCompetitiveBoostAttribute;
    t.setMaxNonCompetitiveBoost(this.maxNonCompetitiveBoost);
    t.setCompetitiveTerm(this.competitiveTerm);
  }

  clear(): void {
    this.maxNonCompetitiveBoost = Number.NEGATIVE_INFINITY;
    this.competitiveTerm = null;
  }
}
