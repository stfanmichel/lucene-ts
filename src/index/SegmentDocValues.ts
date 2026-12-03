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

// Port of org.apache.lucene.index.SegmentDocValues (Lucene 5.2.1).
// Deviations: generations are numbers (-1 = base); the Java code's decRef(List<Long>) keeps its original behaviour of
// only remembering an exception when t != null (so failures are in practice swallowed).

import type { DocValuesProducer } from "../codecs/DocValuesProducer.js";
import type { Directory } from "../store/Directory.js";
import { IOContext } from "../store/IOContext.js";
import { lassert } from "../util/assertions.js";
import { IOUtils } from "../util/IOUtils.js";
import { RefCount } from "../util/RefCount.js";
import type { FieldInfos } from "./FieldInfos.js";
import { SegmentCommitInfo } from "./SegmentCommitInfo.js";
import { SegmentReadState } from "./SegmentReadState.js";

/**
 * Manages the {@link DocValuesProducer} held by {@link SegmentReader} and keeps track of their reference counting.
 */
export class SegmentDocValues {
  private readonly genDVProducers = new Map<number, RefCount<DocValuesProducer>>();

  private newDocValuesProducer(si: SegmentCommitInfo, dir: Directory, gen: number, infos: FieldInfos): RefCount<DocValuesProducer> {
    let dvDir = dir;
    let segmentSuffix = "";
    if (gen !== -1) {
      dvDir = si.info.dir; // gen'd files are written outside CFS, so use SegInfo directory
      segmentSuffix = gen.toString(36);
    }

    // set SegmentReadState to list only the fields that are relevant to that gen
    const srs = new SegmentReadState(dvDir, si.info, infos, IOContext.READ, segmentSuffix);
    const dvFormat = si.info.getCodec()!.docValuesFormat();
    const owner = this;
    return new (class extends RefCount<DocValuesProducer> {
      protected override release(): void {
        this.object.close();
        owner.genDVProducers.delete(gen);
      }
    })(dvFormat.fieldsProducer(srs));
  }

  /** Returns the {@link DocValuesProducer} for the given generation. */
  getDocValuesProducer(gen: number, si: SegmentCommitInfo, dir: Directory, infos: FieldInfos): DocValuesProducer {
    let dvp = this.genDVProducers.get(gen);
    if (dvp === undefined) {
      dvp = this.newDocValuesProducer(si, dir, gen, infos);
      lassert(() => dvp !== null);
      this.genDVProducers.set(gen, dvp);
    } else {
      dvp.incRef();
    }
    return dvp.get();
  }

  /** Decrement the reference count of the given {@link DocValuesProducer} generations. */
  decRef(dvProducersGens: readonly number[]): void {
    let t: unknown = null;
    for (const gen of dvProducersGens) {
      const dvp = this.genDVProducers.get(gen);
      lassert(() => dvp !== undefined, () => "gen=" + gen);
      try {
        dvp!.decRef();
      } catch (th) {
        if (t !== null) {
          t = th;
        }
      }
    }

    if (t !== null) {
      IOUtils.reThrow(t);
    }
  }
}
