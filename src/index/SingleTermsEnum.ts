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

// Port of org.apache.lucene.index.SingleTermsEnum (Lucene 5.2.1).

import type { BytesRef } from "../util/BytesRef.js";
import { AcceptStatus, FilteredTermsEnum } from "./FilteredTermsEnum.js";
import type { TermsEnum } from "./TermsEnum.js";

/** Subclass of FilteredTermsEnum for enumerating a single term. For example, this can be used by {@link MultiTermQuery}s that need only visit one term, but want to preserve MultiTermQuery semantics such as {@link MultiTermQuery#getRewriteMethod}. */
export class SingleTermsEnum extends FilteredTermsEnum {
  private readonly singleRef: BytesRef;

  /** Creates a new <code>SingleTermsEnum</code>. After calling the constructor the enumeration is already pointing to the term, if it exists. */
  constructor(tenum: TermsEnum, termText: BytesRef) {
    super(tenum);
    this.singleRef = termText;
    this.setInitialSeekTerm(termText);
  }

  protected accept(term: BytesRef): AcceptStatus {
    return term.equals(this.singleRef) ? AcceptStatus.YES : AcceptStatus.END;
  }
}
