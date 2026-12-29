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

// Port of org.apache.lucene.search.TimeLimitingCollector (Lucene 5.2.1).
// Deviations: JS has no threads. TimerThread drives its Counter with an (unref'ed) setInterval timer instead of a daemon thread;
// it is started lazily, the first time the global timer thread / counter is requested.

import type { LeafReaderContext } from "../index/LeafReaderContext.js";
import { Counter } from "../util/Counter.js";
import type { Collector } from "./Collector.js";
import { FilterLeafCollector } from "./FilterLeafCollector.js";
import type { LeafCollector } from "./LeafCollector.js";

const LONG_MIN = -(2 ** 63);

/** Thrown when elapsed search time exceeds allowed search time. */
export class TimeExceededException extends Error {
  private readonly timeAllowed: number;
  private readonly timeElapsed: number;
  private readonly lastDocCollected: number;

  /** @internal */
  constructor(timeAllowed: number, timeElapsed: number, lastDocCollected: number) {
    super("Elapsed time: " + timeElapsed + ".  Exceeded allowed search time: " + timeAllowed + " ms.");
    this.name = "TimeExceededException";
    this.timeAllowed = timeAllowed;
    this.timeElapsed = timeElapsed;
    this.lastDocCollected = lastDocCollected;
  }

  /** Returns allowed time (milliseconds). */
  getTimeAllowed(): number {
    return this.timeAllowed;
  }

  /** Returns elapsed time (milliseconds). */
  getTimeElapsed(): number {
    return this.timeElapsed;
  }

  /** Returns last doc (absolute doc id) that was collected when the search time exceeded. */
  getLastDocCollected(): number {
    return this.lastDocCollected;
  }
}

/** Thread-like timer that increments a shared {@link Counter} every <code>resolution</code> milliseconds. */
export class TimerThread {
  /** Thread name */
  static readonly THREAD_NAME = "TimeLimitedCollector timer thread";
  /** Timer resolution (milliseconds) */
  static readonly DEFAULT_RESOLUTION = 20;

  private time = 0;
  private stop = false;
  private resolution: number;
  /** @internal */
  readonly counter: Counter;
  private handle: ReturnType<typeof setTimeout> | null = null;

  constructor(resolution: number, counter: Counter);
  constructor(counter: Counter);
  constructor(a: number | Counter, b?: Counter) {
    if (typeof a === "number") {
      this.resolution = a;
      this.counter = b!;
    } else {
      this.resolution = TimerThread.DEFAULT_RESOLUTION;
      this.counter = a;
    }
  }

  /** Starts the timer. */
  start(): void {
    if (this.handle !== null || this.stop) return;
    const tick = (): void => {
      if (this.stop) return;
      this.counter.addAndGet(this.resolution);
      this.handle = setTimeout(tick, this.resolution);
      // a daemon thread: do not keep the process alive
      (this.handle as { unref?: () => void }).unref?.();
    };
    tick();
  }

  /** Get the timer value in milliseconds. */
  getMilliseconds(): number {
    return this.time;
  }

  /** Stops the timer thread */
  stopTimer(): void {
    this.stop = true;
    if (this.handle !== null) {
      clearTimeout(this.handle);
      this.handle = null;
    }
  }

  /** Return the timer resolution. */
  getResolution(): number {
    return this.resolution;
  }

  /** Set the timer resolution. The default timer resolution is 20 milliseconds. This means that a search required to take no longer than 800 milliseconds may be stopped after 780 to 820 milliseconds. */
  setResolution(resolution: number): void {
    this.resolution = Math.max(resolution, 5); // 5 milliseconds is about the minimum reasonable time for a Object.wait(long) call.
  }
}

let globalTimerThread: TimerThread | null = null;

function timerThreadHolder(): TimerThread {
  if (globalTimerThread === null) {
    globalTimerThread = new TimerThread(Counter.newCounter(true));
    globalTimerThread.start();
  }
  return globalTimerThread;
}

/** The {@link TimeLimitingCollector} is used to timeout search requests that take longer than the maximum allowed search time limit. After this time is exceeded, the search thread is stopped by throwing a {@link TimeExceededException}. */
export class TimeLimitingCollector implements Collector {
  static readonly TimeExceededException = TimeExceededException;
  static readonly TimerThread = TimerThread;

  private t0 = LONG_MIN;
  private timeout = LONG_MIN;
  private collector: Collector;
  private readonly clock: Counter;
  private readonly ticksAllowed: number;
  private _greedy = false;
  private docBase = 0;

  /** Create a TimeLimitedCollector wrapper over another {@link Collector} with a specified timeout. */
  constructor(collector: Collector, clock: Counter, ticksAllowed: number) {
    this.collector = collector;
    this.clock = clock;
    this.ticksAllowed = ticksAllowed;
  }

  /** Syncronize among multiple collectors with identical time out configuration by setting the same time baseline for each time limited collector in the group. */
  setBaseline(clockTime?: number): void {
    if (clockTime === undefined) {
      this.setBaseline(this.clock.get());
      return;
    }
    this.t0 = clockTime;
    this.timeout = this.t0 + this.ticksAllowed;
  }

  /** Checks if this time limited collector is greedy in collecting the last hit. */
  isGreedy(): boolean {
    return this._greedy;
  }

  /** Sets whether this time limited collector is greedy. */
  setGreedy(greedy: boolean): void {
    this._greedy = greedy;
  }

  getLeafCollector(context: LeafReaderContext): LeafCollector {
    this.docBase = context.docBase;
    if (LONG_MIN === this.t0) {
      this.setBaseline();
    }
    const self = this;
    return new (class extends FilterLeafCollector {
      constructor(inner: LeafCollector) {
        super(inner);
      }

      override collect(doc: number): void {
        const time = self.clock.get();
        if (time - self.timeout > 0) {
          if (self._greedy) {
            this.in_.collect(doc);
          }
          throw new TimeExceededException(self.timeout - self.t0, time - self.t0, self.docBase + doc);
        }
        this.in_.collect(doc);
      }
    })(this.collector.getLeafCollector(context));
  }

  needsScores(): boolean {
    return this.collector.needsScores();
  }

  /** This is so the same timer can be used with a multi-phase search process such as grouping. */
  setCollector(collector: Collector): void {
    this.collector = collector;
  }

  /** Returns the global TimerThreads {@link Counter}. */
  static getGlobalCounter(): Counter {
    return timerThreadHolder().counter;
  }

  /** Returns the global {@link TimerThread}. */
  static getGlobalTimerThread(): TimerThread {
    return timerThreadHolder();
  }
}
