/** Shared dump of stored-field documents, mirrors GoldenStoredFields.dumpDoc (Java). */
import { crc32 } from "node:zlib";
import type { Document } from "../src/document/Document.js";

export const utf8 = (s: string): Uint8Array => Buffer.from(s, "utf8");
export const digest = (b: Uint8Array): string => "d" + b.length + ":" + crc32(b);

export function js(s: string): string {
  let o = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) o += '\\"';
    else if (c === 0x5c) o += "\\\\";
    else if (c < 0x20 || c > 0x7e) o += "\\u" + c.toString(16).padStart(4, "0");
    else o += s[i];
  }
  return o + '"';
}

export function dumpDoc(d: Document): string {
  const parts: string[] = [];
  for (const f of d) {
    let kind: string;
    let v: string;
    const bv = f.binaryValue();
    const nv = f.numericValue();
    if (bv !== null) {
      kind = "BytesRef";
      v = digest(bv.bytes.subarray(bv.offset, bv.offset + bv.length));
    } else if (nv !== null) {
      kind = nv.simpleName();
      v = nv.toString() + "|" + f.stringValue();
    } else {
      kind = "String";
      const sv = f.stringValue()!;
      v = sv.length <= 40 ? sv : digest(utf8(sv));
    }
    parts.push(js(f.name() + "|" + kind + "|" + f.fieldType() + "|" + (f.boost() === 1 ? "1.0" : String(f.boost())) + "|" + v));
  }
  return "[" + parts.join(",") + "]";
}

