import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { buildBeginTransaction } from "../../src/t48/commands";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const db = createChipDatabase(readChipsFile(here("../../../../data/chips.json")));
const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/** The reference tool's BEGIN_TRANSACTION for a sample of chips of every protocol (tools/chipdb/begin-compare.ts). */
const reference = readFileSync(here("../fixtures/begin-reference.jsonl"), "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => JSON.parse(line) as { id: string; begin: string });

describe("BEGIN_TRANSACTION against the reference tool", () => {
  it("the fixture covers many chips and every protocol of the database except NAND", () => {
    expect(reference.length).toBeGreaterThan(800);
    const protocols = new Set(reference.map((r) => db.get(r.id)!.protocolId));
    const wanted = new Set(db.chips.map((c) => c.protocolId));
    wanted.delete(0x2d); // NAND with ISP: sizes differ, Phase 5
    for (const protocol of wanted)
      expect(protocols.has(protocol), `protocol 0x${protocol.toString(16)}`).toBe(true);
  });

  it("is byte-identical for every chip in the sample", () => {
    const different: string[] = [];
    for (const { id, begin } of reference) {
      const chip = db.get(id);
      if (!chip) throw new Error(`The fixture names an unknown chip: ${id}`);
      if (hex(buildBeginTransaction(chip)) !== begin) different.push(id);
    }
    expect(different.slice(0, 10)).toEqual([]);
    expect(different).toHaveLength(0);
  });

  it("sets the SPI clock (8 MHz) for the SPI and AT45 protocols, and nothing else, as the reference does", () => {
    for (const protocol of [0x03, 0x04, 0x0f]) {
      const chip = db.chips.find((c) => c.protocolId === protocol)!;
      const msg = buildBeginTransaction(chip);
      expect([msg[24], msg[28]], `protocol 0x${protocol.toString(16)}`).toEqual([1, 1]);
    }
    const lc64 = buildBeginTransaction(db.get("MICROCHIP memory/24LC64")!);
    expect([lc64[24], lc64[28]]).toEqual([0, 0]);
  });

  it("a chosen clock replaces the default", () => {
    const spi = db.chips.find((c) => c.protocolId === 0x03)!;
    expect(buildBeginTransaction(spi, { spiClock: 3 })[28]).toBe(3);
  });
});
