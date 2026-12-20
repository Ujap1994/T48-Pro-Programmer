import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { dataOffset, hasChipId, isWordOrganised } from "../../src/chips/flags";

const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../../data/chips.json", import.meta.url))),
);
const chip = (name: string) => db.chips.find((c) => c.name === name)!;

describe("chip flags, decoded as the reference tool does", () => {
  it("has a chip ID: the ID flag (0x20), not just a non-zero ID", () => {
    expect(hasChipId({ flags: 0x20 })).toBe(true);
    expect(hasChipId({ flags: 0x00100000 })).toBe(false);
    expect(hasChipId(chip("SST37VF512"))).toBe(true);
    expect(hasChipId(chip("AT25010"))).toBe(false);
    expect(hasChipId(chip("24LC64"))).toBe(false);
  });

  it("word organisation: the data-bus-width flag (0x2000)", () => {
    expect(isWordOrganised({ flags: 0x2000 })).toBe(true);
    expect(isWordOrganised({ flags: 0x1000 })).toBe(false);
    expect(isWordOrganised(chip("M5M27C102K@DIP40"))).toBe(true);
    expect(isWordOrganised(chip("SST37VF512"))).toBe(false);
  });

  it("data offset: only chips with the data-memory-address flag (0x1000) start reading at their page size", () => {
    expect(dataOffset({ flags: 0x1000, pageSize: 0x800 })).toBe(0x800);
    expect(dataOffset({ flags: 0x2000, pageSize: 0x800 })).toBe(0);
  });
});
