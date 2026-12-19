/**
 * Builds data/chips.json from minipro's infoic.xml (GPL-3.0-or-later).
 *
 * Usage: npx tsx tools/chipdb/convert.ts <infoic.xml> <out chips.json> <source note>
 *   e.g. npx tsx tools/chipdb/convert.ts infoic.xml data/chips.json "minipro 3e2f491 infoic.xml"
 */
import { readFileSync, writeFileSync } from "node:fs";
import { rowsToFile } from "../../packages/core/src/chips/database";
import { parseInfoic } from "../../packages/core/src/chips/infoic";

const [input, output, source] = process.argv.slice(2);
if (!input || !output || !source) {
  console.error("usage: convert.ts <infoic.xml> <out chips.json> <source note>");
  process.exit(2);
}

const file = rowsToFile(parseInfoic(readFileSync(input, "utf8")), source);
const { rows, ...head } = file;
// One row per line keeps diffs reviewable and the file small.
const text =
  JSON.stringify(head).slice(0, -1) +
  ',"rows":[\n' +
  rows.map((row) => JSON.stringify(row)).join(",\n") +
  "\n]}\n";
writeFileSync(output, text);
console.log(`wrote ${rows.length} entries (${(text.length / 1e6).toFixed(2)} MB) to ${output}`);
