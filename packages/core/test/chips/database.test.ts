import { describe, expect, it } from "vitest";
import type { RawChipRow } from "../../src/chips/infoic";
import { checkWriteSize, createChipDatabase, rowsToFile } from "../../src/chips/database";

const row = (over: Partial<RawChipRow>): RawChipRow => ({
  manufacturer: "Microchip",
  names: "24LC64,24LC64@SOIC8,24LC64@TSSOP8",
  type: 1,
  protocolId: 1,
  variant: 0x1a01,
  readBuffer: 0x80,
  writeBuffer: 0x20,
  codeSize: 0x2000,
  dataSize: 0,
  dataSize2: 0,
  pageSize: 0x20,
  pagesPerBlock: 0,
  chipId: 0,
  voltages: 0,
  pulseDelay: 0x2710,
  flags: 0x00100000,
  chipInfo: 0,
  pinMap: 0x806b,
  packageDetails: 0x08000b00,
  config: null,
  ...over,
});

const db = createChipDatabase(
  rowsToFile(
    [
      row({}),
      row({ manufacturer: "Atmel", names: "AT24C64,AT24C64@SOIC8" }),
      row({
        manufacturer: "Winbond",
        names: "W25Q32,W25Q32@SOIC8",
        type: 1,
        protocolId: 3,
        codeSize: 0x400000,
      }),
      row({
        manufacturer: "Atmel",
        names: "ATMEGA328P",
        type: 2,
        protocolId: 0x45,
        codeSize: 0x8000,
      }),
    ],
    "test",
  ),
);

describe("chip database", () => {
  it("turns comma-separated names into one entry per package variant", () => {
    const lc = db.search("24lc64");
    expect(lc.map((c) => [c.id, c.package])).toEqual([
      ["Microchip/24LC64", "DIP8"],
      ["Microchip/24LC64@SOIC8", "SOIC8"],
      ["Microchip/24LC64@TSSOP8", "TSSOP8"],
    ]);
    expect(lc.every((c) => c.codeSize === 0x2000 && c.pageSize === 32)).toBe(true);
  });

  it("maps type codes and assigns support levels conservatively", () => {
    expect(db.get("Microchip/24LC64")).toMatchObject({ type: "memory", support: "experimental" });
    // An SPI flash: its read sequence is verified against the reference, writing is not.
    expect(db.get("Winbond/W25Q32")).toMatchObject({
      type: "memory",
      support: "trace-verified",
      canRead: true,
      canWrite: false,
    });
    expect(db.get("Atmel/ATMEGA328P")).toMatchObject({ type: "mcu", support: "listed" });
  });

  it("ranks names that start with the query first and requires every word to match", () => {
    expect(db.search("at24")[0]?.name).toBe("AT24C64");
    expect(db.search("atmel 24c64").map((c) => c.id)).toEqual([
      "Atmel/AT24C64",
      "Atmel/AT24C64@SOIC8",
    ]);
    expect(db.search("")).toHaveLength(db.chips.length);
  });

  it("filters by manufacturer, type, package and support level", () => {
    expect(db.search("", { manufacturer: "Winbond" })).toHaveLength(2);
    expect(db.search("", { type: "mcu" })).toHaveLength(1);
    expect(db.search("24", { package: "SOIC8" }).map((c) => c.manufacturer)).toEqual([
      "Microchip",
      "Atmel",
    ]);
    expect(db.search("", { support: "experimental" }).length).toBe(5);
  });

  it("lists manufacturers and packages for the filter UI", () => {
    expect(db.manufacturers()).toEqual(["Atmel", "Microchip", "Winbond"]);
    expect(db.packages()).toEqual(["DIP8", "SOIC8", "TSSOP8"]);
  });

  it("keeps ids unique when the source defines the same name twice (#2, #3, ...)", () => {
    const twice = createChipDatabase(
      rowsToFile(
        [
          row({ names: "NAND1G", chipId: 0xf8dc }),
          row({ names: "NAND1G", chipId: 0xaddc }),
          row({ names: "NAND1G", chipId: 0x1234 }),
        ],
        "test",
      ),
    );
    expect(twice.chips.map((c) => c.id)).toEqual([
      "Microchip/NAND1G",
      "Microchip/NAND1G#2",
      "Microchip/NAND1G#3",
    ]);
    expect(twice.get("Microchip/NAND1G#2")?.chipId).toBe(0xaddc);
    expect(twice.chips.map((c) => c.name)).toEqual(["NAND1G", "NAND1G", "NAND1G"]);
  });

  it("returns undefined for an unknown id", () => {
    expect(db.get("Nobody/NOCHIP")).toBeUndefined();
  });
});

describe("checkWriteSize", () => {
  const chip = db.get("Microchip/24LC64")!;

  it("accepts exactly the chip size", () => {
    expect(checkWriteSize(chip, 8192)).toEqual({ ok: true });
  });

  it.each([0, 8191, 8193])("refuses %i bytes and names both sizes", (bytes) => {
    const result = checkWriteSize(chip, bytes);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("8192");
      expect(result.reason).toContain(String(bytes));
    }
  });
});
