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

// Port of org.apache.lucene.analysis.tokenattributes.TermToBytesRefAttribute (Lucene 5.2.1).
// Deviation (all token attributes): the Java interface X and its implementation XImpl live in ONE file; the interface is an abstract class
// used as the lookup key of AttributeSource, and XImpl lists it in its static `attributeInterfaces` (see util/AttributeImpl.ts).

import { Attribute } from "../../util/Attribute.js";
import type { BytesRef } from "../../util/BytesRef.js";

/** This attribute is requested by TermsHashPerField to index the contents. This attribute can be used to customize the final byte[] encoding of terms. */
export abstract class TermToBytesRefAttribute extends Attribute {
  /** Updates the bytes {@link #getBytesRef()} to contain this term's final encoding. */
  abstract fillBytesRef(): void;

  /** Retrieve this attribute's BytesRef. The bytes are updated from the current term when the consumer calls {@link #fillBytesRef()}. */
  abstract getBytesRef(): BytesRef;
}
