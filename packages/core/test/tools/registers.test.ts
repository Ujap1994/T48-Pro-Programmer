import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  decodeRegister,
  formatFields,
  formatRegisterValue,
  validateRegisterMap,
  type DisplaySettings,
  type RegisterMap,
} from "../../src/tools/registers";

const dir = fileURLToPath(new URL("../../../../data/registers/", import.meta.url));
const load = (file: string): unknown => JSON.parse(readFileSync(dir + file, "utf8"));
const settings = (over: Partial<DisplaySettings> = {}): DisplaySettings => ({
  radix: 2,
  groupBits: 4,
  msbFirst: true,
  showNames: true,
  showReserved: true,
  ...over,
});

describe("bundled register maps", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

  it("ships DS1307 and DS3231", () => {
    expect(files).toEqual(expect.arrayContaining(["ds1307.json", "ds3231.json"]));
  });

  it.each(files)("%s is valid, marked unverified and fully described", (file) => {
    const map = validateRegisterMap(load(file));
    expect(map.verified).toBe(false);
    expect(map.source).not.toBe("");
    for (const r of map.registers) {
      expect(r.name.trim()).not.toBe("");
      for (const bit of r.bits) expect(bit.name.trim()).not.toBe("");
    }
  });
});

describe("decodeRegister", () => {
  const ds1307 = validateRegisterMap(load("ds1307.json"));
  const control = ds1307.registers.find((r) => r.address === 0x07)!;

  it("splits the DS1307 control register into named bit fields and reserved gaps", () => {
    const fields = decodeRegister(control, 0x93);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f.value]));
    expect(byName).toMatchObject({ OUT: 1, SQWE: 1, RS1: 1, RS0: 1 });
    expect(fields.filter((f) => f.name === "reserved").every((f) => f.value === 0)).toBe(true);
    expect(fields.reduce((n, f) => n + (f.to - f.from + 1), 0)).toBe(8); // every bit belongs to exactly one field
  });

  it("describes known values in words", () => {
    const rs = decodeRegister(control, 0x03).filter((f) => f.name === "RS1" || f.name === "RS0");
    expect(rs).toHaveLength(2);
    const ds3231 = validateRegisterMap(load("ds3231.json"));
    const hours = ds3231.registers.find((r) => r.address === 0x02)!;
    expect(decodeRegister(hours, 0x40).find((f) => f.name === "12/24")!.text).toMatch(/12/);
  });
});

describe("display settings", () => {
  it("formats a value in binary (grouped, either bit order), hexadecimal and decimal", () => {
    expect(formatRegisterValue(0x93, settings())).toBe("1001 0011");
    expect(formatRegisterValue(0x93, settings({ msbFirst: false }))).toBe("1100 1001");
    expect(formatRegisterValue(0x93, settings({ groupBits: 8 }))).toBe("10010011");
    expect(formatRegisterValue(0x93, settings({ radix: 16 }))).toBe("0x93");
    expect(formatRegisterValue(0x93, settings({ radix: 10 }))).toBe("147");
  });

  it("can hide reserved fields and names", () => {
    const map = validateRegisterMap(load("ds1307.json"));
    const fields = decodeRegister(
      map.registers.find((r) => r.address === 0x07)!,
      0x93,
    );
    expect(formatFields(fields, settings()).some((l) => /reserved/i.test(l))).toBe(true);
    expect(
      formatFields(fields, settings({ showReserved: false })).some((l) => /reserved/i.test(l)),
    ).toBe(false);
    expect(formatFields(fields, settings({ showNames: false })).every((l) => !/OUT/.test(l))).toBe(
      true,
    );
  });
});

describe("validateRegisterMap", () => {
  const base = (): RegisterMap => ({
    format: "t48-registers/1",
    device: "X",
    source: "test",
    verified: false,
    width: 8,
    registers: [{ address: 0, name: "A", bits: [{ name: "F", from: 0, to: 3 }] }],
  });

  it("accepts a valid map", () => {
    expect(validateRegisterMap(base()).device).toBe("X");
  });

  it.each([
    [
      "overlapping bits",
      (m: RegisterMap) => m.registers[0]!.bits.push({ name: "G", from: 3, to: 4 }),
    ],
    ["to below from", (m: RegisterMap) => m.registers[0]!.bits.push({ name: "G", from: 6, to: 5 })],
    ["bit above 7", (m: RegisterMap) => m.registers[0]!.bits.push({ name: "G", from: 6, to: 8 })],
    [
      "duplicate address",
      (m: RegisterMap) => m.registers.push({ address: 0, name: "B", bits: [] }),
    ],
    ["wrong format", (m: RegisterMap) => ((m as { format: string }).format = "other/9")],
    ["empty name", (m: RegisterMap) => (m.registers[0]!.name = "")],
  ])("rejects %s", (_label, mutate) => {
    const m = base();
    mutate(m);
    expect(() => validateRegisterMap(m)).toThrow();
  });

  it("rejects things that are not a map at all", () => {
    for (const raw of [null, 5, "x", [], {}]) expect(() => validateRegisterMap(raw)).toThrow();
  });
});
