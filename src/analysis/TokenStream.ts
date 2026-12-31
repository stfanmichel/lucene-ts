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

// Port of org.apache.lucene.analysis.TokenStream (Lucene 5.2.1).
// Deviation: the assertFinal() class-modifier check has no equivalent and is dropped.

import type { Closeable } from "../io/Closeable.js";
import { AttributeFactory } from "../util/AttributeFactory.js";
import { AttributeSource } from "../util/AttributeSource.js";
import { PackedTokenAttributeImpl } from "./tokenattributes/PackedTokenAttributeImpl.js";
import { PositionIncrementAttribute } from "./tokenattributes/PositionIncrementAttribute.js";

/** A <code>TokenStream</code> enumerates the sequence of tokens, either from {@link Field}s of a {@link Document} or from query text. */
export abstract class TokenStream extends AttributeSource implements Closeable {
  /** Default {@link AttributeFactory} instance that should be used for TokenStreams. */
  static readonly DEFAULT_TOKEN_ATTRIBUTE_FACTORY: AttributeFactory = AttributeFactory.getStaticImplementation(AttributeFactory.DEFAULT_ATTRIBUTE_FACTORY, PackedTokenAttributeImpl);

  /** A TokenStream using the default attribute factory. */
  protected constructor();
  /** A TokenStream that uses the same attributes as the supplied one. */
  protected constructor(input: AttributeSource);
  /** A TokenStream using the supplied AttributeFactory for creating new {@link Attribute} instances. */
  protected constructor(factory: AttributeFactory);
  protected constructor(arg?: AttributeSource | AttributeFactory) {
    if (arg === undefined) super(TokenStream.DEFAULT_TOKEN_ATTRIBUTE_FACTORY);
    else if (arg instanceof AttributeSource) super(arg);
    else super(arg);
  }

  /** Consumers (i.e., {@link IndexWriter}) use this method to advance the stream to the next token. Implementing classes must implement this method and update the appropriate {@link AttributeImpl}s with the attributes of the next token. */
  abstract incrementToken(): boolean;

  /** This method is called by the consumer after the last token has been consumed, after {@link #incrementToken()} returned <code>false</code> (using the new <code>TokenStream</code> API). Streams implementing the old API should upgrade to use this feature. */
  end(): void {
    clearAttributesOf(this); // LUCENE-3849: don't consume dirty atts
    const posIncAtt = this.getAttribute(PositionIncrementAttribute);
    if (posIncAtt !== null) {
      posIncAtt.setPositionIncrement(0);
    }
  }

  /** This method is called by a consumer before it begins consumption using {@link #incrementToken()}. */
  reset(): void {}

  /** Releases resources associated with this stream. */
  close(): void {}
}

function clearAttributesOf(ts: AttributeSource): void {
  ts.clearAttributes();
}
