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

// Port of org.apache.lucene.codecs.NormsFormat (Lucene 5.2.1) -- PARTIAL.
//
// Only the type exists so far (Codec refers to it). The reader/writer factory methods are added with milestone M4
// of ROADMAP-LECTURE.md, when the classes they return are ported.

/** Encodes/decodes per-document score normalization values. */
export abstract class NormsFormat {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}
}
