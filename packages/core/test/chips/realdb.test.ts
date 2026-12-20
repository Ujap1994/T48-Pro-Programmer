import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";

const path = fileURLToPath(new URL("../../../../data/chips.json", import.meta.url));
const db = createChipDatabase(readChipsFile(path));

describe("committed chip database (data/chips.json)", () => {
  it("covers about 29,700 T48 devices with unique ids", () => {
    expect(db.chips.length).toBeGreaterThan(29_000);
    expect(db.chips.length).toBeLessThan(31_000);
    expect(new Set(db.chips.map((c) => c.id)).size).toBe(db.chips.length);
  });

  it("describes the 24LC64 test chip exactly as measured on the device", () => {
    const variants = db.chips.filter(
      (c) => c.name.startsWith("24LC64") && c.manufacturer.startsWith("MICROCHIP"),
    );
    expect(variants.map((c) => c.package).sort()).toEqual(["DFN8", "DIP8", "SOIC8", "TSSOP8"]);
    for (const chip of variants) {
      expect(chip).toMatchObject({
        type: "memory",
        protocolId: 0x01,
        codeSize: 0x2000,
        pageSize: 32,
        readBuffer: 0x80,
        writeBuffer: 0x20,
      });
    }
  });

  it("marks only the chip tested on real hardware as hardware-verified", () => {
    const verified = db.chips.filter((c) => c.support === "hardware-verified").map((c) => c.id);
    expect(verified).toEqual(["MICROCHIP memory/24LC64"]);
  });

  it("marks the rest of the 24Cxx I2C EEPROM family as experimental; others are trace-verified (read only) or listed", () => {
    for (const chip of db.chips) {
      if (chip.support === "hardware-verified") continue;
      const isI2cMemory = chip.type === "memory" && chip.protocolId === 0x01;
      // (The few I2C chips with a second memory area stay listed, see capabilities.test.ts.)
      if (isI2cMemory) expect(["experimental", "listed"]).toContain(chip.support);
      else expect(["trace-verified", "listed"]).toContain(chip.support);
    }
    expect(db.search("", { support: "experimental" }).length).toBeGreaterThan(100);
  });

  it("finds chips by free text across manufacturers", () => {
    expect(db.search("24lc64").length).toBeGreaterThanOrEqual(3);
    expect(db.manufacturers().length).toBeGreaterThan(100);
  });
});
