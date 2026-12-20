/**
 * Compares our BEGIN_TRANSACTION message with the reference tool's for every chip of the database.
 *
 *   npx tsx tools/chipdb/begin-compare.ts <dump.txt> [--fixture <out.jsonl>]
 *
 * `dump.txt` comes from tools/trace/begin-reference.sh. Exit code 1 when a chip differs for a reason that is
 * not known (NAND flash, protocol 0x2d, is a known difference: Phase 5). With `--fixture` a compact sample of
 * reference messages is written for the unit test (packages/core/test/t48/begin-reference.test.ts).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createChipDatabase } from "../../packages/core/src/chips/database";
import { readChipsFile } from "../../packages/core/src/chips/file";
import { buildBeginTransaction } from "../../packages/core/src/t48/commands";

const [dumpPath, flag, fixturePath] = process.argv.slice(2);
if (!dumpPath) {
  console.error("usage: begin-compare.ts <dump.txt> [--fixture <out.jsonl>]");
  process.exit(2);
}
const KNOWN_DIFFERENT_PROTOCOLS = new Set([0x2d]); // NAND with ISP: sizes differ, Phase 5

const db = createChipDatabase(
  readChipsFile(new URL("../../data/chips.json", import.meta.url).pathname),
);
const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

const lines = readFileSync(dumpPath, "utf8").split("\n");
const ref: { name: string; begin?: string }[] = [];
for (let i = 0; i < lines.length; i++) {
  const line = lines[i]!;
  if (!line.startsWith("CHIP ")) continue;
  const match = /^OUT 64 (03[0-9a-f]{126})$/.exec(lines[i + 1] ?? "");
  ref.push({ name: line.slice(5), begin: match?.[1] });
}

// Our chips are the reference's entries in the same order (the database was converted from the same XML).
let cursor = 0;
const rows: { id: string; protocol: number; reference: string; ours: string; support: string }[] =
  [];
let unaligned = 0;
let withoutBegin = 0;
for (const chip of db.chips) {
  let at = cursor;
  while (at < ref.length && ref[at]!.name !== chip.name) at++;
  if (at >= ref.length) {
    unaligned++;
    continue;
  }
  cursor = at + 1;
  const begin = ref[at]!.begin;
  if (!begin) {
    withoutBegin++;
    continue;
  }
  rows.push({
    id: chip.id,
    protocol: chip.protocolId,
    reference: begin,
    ours: hex(buildBeginTransaction(chip)),
    support: chip.support,
  });
}

const byProtocol = new Map<number, { total: number; same: number }>();
let unknownDifferences = 0;
for (const row of rows) {
  const entry = byProtocol.get(row.protocol) ?? { total: 0, same: 0 };
  entry.total++;
  if (row.ours === row.reference) entry.same++;
  else if (!KNOWN_DIFFERENT_PROTOCOLS.has(row.protocol)) unknownDifferences++;
  byProtocol.set(row.protocol, entry);
}
console.log(
  `chips ${db.chips.length}: compared ${rows.length}, unaligned ${unaligned}, no BEGIN (bit-banged) ${withoutBegin}`,
);
console.log(
  `identical ${rows.filter((r) => r.ours === r.reference).length}, different ${rows.filter((r) => r.ours !== r.reference).length}, unexplained differences ${unknownDifferences}`,
);
for (const [protocol, v] of [...byProtocol].sort((a, b) => b[1].total - a[1].total)) {
  if (v.same !== v.total)
    console.log(`  protocol 0x${protocol.toString(16)}: ${v.total - v.same} of ${v.total} differ`);
}

if (flag === "--fixture" && fixturePath) {
  const stride = Math.max(1, Math.floor(rows.length / 900));
  const seen = new Map<number, number>();
  const picked = rows.filter((row, i) => {
    if (KNOWN_DIFFERENT_PROTOCOLS.has(row.protocol)) return false;
    const n = seen.get(row.protocol) ?? 0;
    seen.set(row.protocol, n + 1);
    return i % stride === 0 || n < 3 || row.support === "hardware-verified";
  });
  const header = {
    format: "t48-begin-reference/1",
    source: "minipro@3e2f491, T48 BEGIN_TRANSACTION of each chip (tools/trace/begin-reference.sh)",
    note: `${picked.length} of ${rows.length} chips: every ${stride}th, the first three of each protocol, the hardware-verified chip. NAND (0x2d) is left out (Phase 5).`,
  };
  writeFileSync(
    fixturePath,
    [
      JSON.stringify(header),
      ...picked.map((r) => JSON.stringify({ id: r.id, begin: r.reference })),
    ].join("\n") + "\n",
  );
  console.log(`wrote ${picked.length} reference messages to ${fixturePath}`);
}
process.exit(unknownDifferences > 0 ? 1 : 0);
