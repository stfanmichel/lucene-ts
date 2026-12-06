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

// Replacement for Java's META-INF/services registrations (SPI) of the codecs shipped with this port.
// Importing this module registers them; Codec.forName("Lucene50") needs it.

import { Codec } from "./Codec.js";
import { DocValuesFormat } from "./DocValuesFormat.js";
import { PostingsFormat } from "./PostingsFormat.js";
import { Lucene50Codec } from "./lucene50/Lucene50Codec.js";
import { Lucene50DocValuesFormat } from "./lucene50/Lucene50DocValuesFormat.js";
import { Lucene50PostingsFormat } from "./lucene50/Lucene50PostingsFormat.js";

Codec.register(new Lucene50Codec());
PostingsFormat.register(new Lucene50PostingsFormat());
DocValuesFormat.register(new Lucene50DocValuesFormat());
