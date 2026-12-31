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

// Port of org.apache.lucene.util.Attribute (Lucene 5.2.1).
// Deviation: Java attribute INTERFACES are modelled as abstract classes (see AttributeSource): the class object is the key under
// which an attribute is looked up, and implementations declare it in a static `attributeInterfaces` array.

/** Base interface for attributes. */
export abstract class Attribute {}

/** The "class object" of an attribute interface (an abstract class), or of a concrete AttributeImpl used as its own interface. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AttributeClass<T = unknown> = abstract new (...args: any[]) => T;
