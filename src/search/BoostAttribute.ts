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
// Port of org.apache.lucene.search.BoostAttribute + BoostAttributeImpl (Lucene 5.2.1).
// Deviation: attributes are keyed by class in this port's AttributeSource, so the interface and its Impl are one class.

import { AttributeImpl } from "../util/AttributeSource.js";

/** Add this {@link Attribute} to a {@link TermsEnum} returned by {@link MultiTermQuery#getTermsEnum} and update the boost on each returned term. */
export class BoostAttribute extends AttributeImpl {
  private boost = 1.0;

  /** Sets the boost in this attribute */
  setBoost(boost: number): void {
    this.boost = Math.fround(boost);
  }

  /** Retrieves the boost, default is 1.0f. */
  getBoost(): number {
    return this.boost;
  }

  clear(): void {
    this.boost = 1.0;
  }

  copyTo(target: AttributeImpl): void {
    (target as BoostAttribute).setBoost(this.boost);
  }
}
