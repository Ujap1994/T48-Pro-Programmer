import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MAX_READ_BYTES,
  READ_VERIFIED_PROTOCOLS,
  createChipDatabase,
} from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { hasChipId } from "../../src/chips/flags";

const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../../data/chips.json", import.meta.url))),
);

describe("what the app may do with a chip", () => {
  it("the hardware-verified chip can be read and written, as before", () => {
    const chip = db.get("MICROCHIP memory/24LC64")!;
    expect(chip).toMatchObject({ support: "hardware-verified", canRead: true, canWrite: true });
  });

  it("only I2C EEPROMs (protocol 1) can be written, exactly the chips that could before", () => {
    const writable = db.chips.filter((c) => c.canWrite);
    expect(writable).toHaveLength(2751);
    expect(writable.every((c) => c.type === "memory" && c.protocolId === 0x01)).toBe(true);
    expect(writable.every((c) => c.canRead)).toBe(true);
    expect(
      writable.every((c) => c.support === "hardware-verified" || c.support === "experimental"),
    ).toBe(true);
  });

  it("a chip whose read sequence was verified against the reference is trace-verified and read-only", () => {
    const readOnly = db.chips.filter((c) => c.canRead && !c.canWrite);
    expect(readOnly.length).toBeGreaterThan(10_000);
    for (const c of readOnly) {
      expect(c.support, c.id).toBe("trace-verified");
      expect(c.type === "memory" || c.type === "sram", c.id).toBe(true);
      expect(READ_VERIFIED_PROTOCOLS.has(c.protocolId), c.id).toBe(true);
      expect([c.dataSize, c.dataSize2], c.id).toEqual([0, 0]);
      expect(c.readBuffer, c.id).toBeGreaterThan(0);
      expect(c.codeSize, c.id).toBeGreaterThan(0);
      expect(c.codeSize, c.id).toBeLessThanOrEqual(MAX_READ_BYTES);
    }
  });

  it("I2C EEPROMs with a second memory area (the reference tool reads it too) stay listed", () => {
    const withUserArea = db.chips.filter(
      (c) => c.protocolId === 0x01 && (c.dataSize > 0 || c.dataSize2 > 0),
    );
    expect(withUserArea.map((c) => c.name).sort()).toEqual([
      "AT24RF08A@SOIC8",
      "AT24RF08B@SOIC8",
      "AT24RF08C@SOIC8",
      "PCA24S08@SOIC8",
      "PCA24S08@TSSOP8",
    ]);
    expect(withUserArea.every((c) => !c.canRead && !c.canWrite && c.support === "listed")).toBe(
      true,
    );
  });

  it("entries the reference tool cannot load stay listed: nothing can be compared with it", () => {
    for (const id of ["ATMEL/AT28C256E", "ATMEL/AT28C256E@SOIC28", "ATMEL/AT28C256E@PLCC32"]) {
      expect(db.get(id), id).toMatchObject({ canRead: false, canWrite: false, support: "listed" });
    }
  });

  it("memories too large to hold as one image stay listed", () => {
    const huge = db.chips.filter(
      (c) => (c.type === "memory" || c.type === "sram") && c.codeSize > MAX_READ_BYTES,
    );
    expect(huge.length).toBeGreaterThan(40);
    expect(huge.every((c) => !c.canRead && c.support === "listed")).toBe(true);
  });

  it("chips with extra data memory (OTP, security registers) stay listed: the reference reads more for them", () => {
    const withData = db.chips.filter(
      (c) => c.protocolId !== 0x01 && (c.dataSize > 0 || c.dataSize2 > 0),
    );
    expect(withData.length).toBeGreaterThan(1000);
    expect(withData.every((c) => !c.canRead && c.support === "listed")).toBe(true);
  });

  it("microcontrollers, PLDs, NAND, eMMC and logic ICs stay listed", () => {
    for (const type of ["mcu", "pld", "nand", "emmc", "logic", "vga"] as const) {
      const chips = db.chips.filter((c) => c.type === type);
      expect(
        chips.every((c) => !c.canRead && !c.canWrite && c.support === "listed"),
        type,
      ).toBe(true);
    }
  });

  it("facts the read sequence relies on hold for every readable chip", () => {
    for (const c of db.chips.filter((x) => x.canRead)) {
      expect(c.codeSize % c.readBuffer, `${c.id}: size is a whole number of blocks`).toBe(0);
      expect(
        c.readBuffer,
        `${c.id}: the block size fits the 16-bit length field`,
      ).toBeLessThanOrEqual(0xffff);
      // The reference decides by the ID flag; the database agrees with the ID value (so no chip is checked wrongly).
      expect(hasChipId(c), `${c.id}: ID flag and ID value agree`).toBe(c.chipId !== 0);
    }
  });

  it("a listed chip can do nothing, and every other chip can at least be read", () => {
    for (const c of db.chips) {
      if (c.support === "listed") expect([c.canRead, c.canWrite], c.id).toEqual([false, false]);
      else expect(c.canRead, c.id).toBe(true);
    }
  });

  it("the sets of chips line up with the survey of the reference tool", () => {
    const counts = new Map<string, number>();
    for (const c of db.chips) counts.set(c.support, (counts.get(c.support) ?? 0) + 1);
    expect(counts.get("hardware-verified")).toBe(1);
    expect(counts.get("experimental")).toBe(2750);
    expect(counts.get("trace-verified")).toBeGreaterThan(10_000);
  });
});
