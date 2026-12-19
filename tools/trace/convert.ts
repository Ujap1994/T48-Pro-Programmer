/**
 * Converts a raw minipro USB log into a sanitized `t48-trace/1` fixture.
 *
 * Usage: npx tsx tools/trace/convert.ts <raw.log> <out.trace.jsonl> <note> [firmware]
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  parseMiniproLog,
  sanitizeTrace,
  serializeTrace,
} from "../../packages/core/src/transport/trace";

const [input, output, note, firmware = "0x123"] = process.argv.slice(2);
if (!input || !output || !note) {
  console.error("usage: convert.ts <raw.log> <out.trace.jsonl> <note> [firmware]");
  process.exit(2);
}

const entries = sanitizeTrace(parseMiniproLog(readFileSync(input, "utf8")));
const header = {
  format: "t48-trace/1",
  source: "minipro@3e2f491",
  firmware,
  sanitized: true,
  note,
} as const;
writeFileSync(output, serializeTrace(header, entries));
console.log(`wrote ${entries.length} transfers to ${output}`);
