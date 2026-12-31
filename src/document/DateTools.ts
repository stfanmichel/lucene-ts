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

// Port of org.apache.lucene.document.DateTools (Lucene 5.2.1).
// Deviations: a java.util.Date is its epoch milliseconds (number); all calendar math is done in GMT (as in Java) with Date.UTC;
// stringToDate parses the fixed-width yyyyMMddHHmmssSSS prefix leniently (SimpleDateFormat-like rollover of out-of-range fields).

import { IllegalArgumentException, ParseException } from "../errors.js";

/** Specifies the time granularity. */
export enum Resolution {
  YEAR = "year",
  MONTH = "month",
  DAY = "day",
  HOUR = "hour",
  MINUTE = "minute",
  SECOND = "second",
  MILLISECOND = "millisecond",
}

const FORMAT_LEN: Record<Resolution, number> = {
  [Resolution.YEAR]: 4,
  [Resolution.MONTH]: 6,
  [Resolution.DAY]: 8,
  [Resolution.HOUR]: 10,
  [Resolution.MINUTE]: 12,
  [Resolution.SECOND]: 14,
  [Resolution.MILLISECOND]: 17,
};

function pad(n: number, w: number): string {
  let s = String(Math.abs(n));
  while (s.length < w) s = "0" + s;
  return s;
}

/** Provides support for converting dates to strings and vice-versa. The strings are structured so that lexicographic sorting orders them by date. */
export const DateTools = {
  Resolution,

  /** Converts a Date (epoch milliseconds) to a string suitable for indexing. */
  dateToString(date: number, resolution: Resolution): string {
    return DateTools.timeToString(date, resolution);
  },

  /** Converts a millisecond time to a string suitable for indexing. */
  timeToString(time: number, resolution: Resolution): string {
    const d = new Date(DateTools.round(time, resolution));
    const full =
      pad(d.getUTCFullYear(), 4) +
      pad(d.getUTCMonth() + 1, 2) +
      pad(d.getUTCDate(), 2) +
      pad(d.getUTCHours(), 2) +
      pad(d.getUTCMinutes(), 2) +
      pad(d.getUTCSeconds(), 2) +
      pad(d.getUTCMilliseconds(), 3);
    return full.substring(0, FORMAT_LEN[resolution]);
  },

  /** Converts a string produced by timeToString or dateToString back to a time, represented as the number of milliseconds since January 1, 1970, 00:00:00 GMT. */
  stringToTime(dateString: string): number {
    return DateTools.stringToDate(dateString);
  },

  /** Converts a string produced by timeToString or dateToString back to a time (epoch milliseconds). */
  stringToDate(dateString: string): number {
    const len = dateString.length;
    if (![4, 6, 8, 10, 12, 14, 17].includes(len) || !/^\d+$/.test(dateString)) {
      throw new ParseException("Input is not a valid date string: " + dateString, 0);
    }
    const f = (a: number, b: number, dflt: number): number => (len >= b ? parseInt(dateString.substring(a, b), 10) : dflt);
    const dt = new Date(0);
    dt.setUTCFullYear(f(0, 4, 1970), f(4, 6, 1) - 1, f(6, 8, 1));
    dt.setUTCHours(f(8, 10, 0), f(10, 12, 0), f(12, 14, 0), f(14, 17, 0));
    return dt.getTime();
  },

  /** Limit a date's resolution. */
  round(time: number, resolution: Resolution): number {
    const d = new Date(time);
    switch (resolution) {
      case Resolution.YEAR:
        d.setUTCMonth(0);
      // falls through
      case Resolution.MONTH:
        d.setUTCDate(1);
      // falls through
      case Resolution.DAY:
        d.setUTCHours(0);
      // falls through
      case Resolution.HOUR:
        d.setUTCMinutes(0);
      // falls through
      case Resolution.MINUTE:
        d.setUTCSeconds(0);
      // falls through
      case Resolution.SECOND:
        d.setUTCMilliseconds(0);
      // falls through
      case Resolution.MILLISECOND:
        break;
      default:
        throw new IllegalArgumentException("unknown resolution " + resolution);
    }
    return d.getTime();
  },
};

