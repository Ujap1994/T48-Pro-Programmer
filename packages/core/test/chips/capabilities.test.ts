import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { READ_VERIFIED_PROTOCOLS, createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";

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
    expect(writable).toHaveLength(2756);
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
    }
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
    expect(counts.get("experimental")).toBe(2755);
    expect(counts.get("trace-verified")).toBeGreaterThan(10_000);
  });
});
