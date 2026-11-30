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

// Port of org.apache.lucene.codecs.StoredFieldsFormat (Lucene 5.2.1) -- READ SIDE.
//
// fieldsWriter(Directory, SegmentInfo, IOContext) belongs to the write path (StoredFieldsWriter) and is not ported yet.

import type { FieldInfos } from "../index/FieldInfos.js";
import type { SegmentInfo } from "../index/SegmentInfo.js";
import type { Directory } from "../store/Directory.js";
import type { IOContext } from "../store/IOContext.js";
import type { StoredFieldsReader } from "./StoredFieldsReader.js";

/** Controls the format of stored fields */
export abstract class StoredFieldsFormat {
  /** Sole constructor. (For invocation by subclass constructors, typically implicit.) */
  protected constructor() {}

  /** Returns a {@link StoredFieldsReader} to load stored fields. */
  abstract fieldsReader(directory: Directory, si: SegmentInfo, fn: FieldInfos, context: IOContext): StoredFieldsReader;
}
