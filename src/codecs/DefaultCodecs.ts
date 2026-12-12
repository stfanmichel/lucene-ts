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
import { Lucene40Codec } from "./lucene40/Lucene40Codec.js";
import { Lucene40PostingsFormat } from "./lucene40/Lucene40PostingsFormat.js";
import { Lucene41Codec } from "./lucene41/Lucene41Codec.js";
import { Lucene41PostingsFormat } from "./lucene41/Lucene41PostingsFormat.js";
import { Lucene410Codec } from "./lucene410/Lucene410Codec.js";
import { Lucene410DocValuesFormat } from "./lucene410/Lucene410DocValuesFormat.js";
import { Lucene42Codec } from "./lucene42/Lucene42Codec.js";
import { Lucene42DocValuesFormat } from "./lucene42/Lucene42DocValuesFormat.js";
import { Lucene45Codec } from "./lucene45/Lucene45Codec.js";
import { Lucene45DocValuesFormat } from "./lucene45/Lucene45DocValuesFormat.js";
import { Lucene46Codec } from "./lucene46/Lucene46Codec.js";
import { Lucene49Codec } from "./lucene49/Lucene49Codec.js";
import { Lucene49DocValuesFormat } from "./lucene49/Lucene49DocValuesFormat.js";
import { Lucene50Codec } from "./lucene50/Lucene50Codec.js";
import { Lucene50DocValuesFormat } from "./lucene50/Lucene50DocValuesFormat.js";
import { Lucene50PostingsFormat } from "./lucene50/Lucene50PostingsFormat.js";

Codec.register(new Lucene50Codec());
PostingsFormat.register(new Lucene50PostingsFormat());
DocValuesFormat.register(new Lucene50DocValuesFormat());

// backward-codecs (index formats 4.0 -> 4.10, read only); same registrations as backward-codecs' META-INF/services.
Codec.register(new Lucene40Codec());
Codec.register(new Lucene41Codec());
Codec.register(new Lucene42Codec());
Codec.register(new Lucene45Codec());
Codec.register(new Lucene46Codec());
Codec.register(new Lucene49Codec());
Codec.register(new Lucene410Codec());
PostingsFormat.register(new Lucene40PostingsFormat());
PostingsFormat.register(new Lucene41PostingsFormat());
DocValuesFormat.register(new Lucene42DocValuesFormat());
DocValuesFormat.register(new Lucene45DocValuesFormat());
DocValuesFormat.register(new Lucene49DocValuesFormat());
DocValuesFormat.register(new Lucene410DocValuesFormat());
