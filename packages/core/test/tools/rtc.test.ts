import { describe, expect, it } from "vitest";
import { decodeDs1307Time, encodeDs1307Time } from "../../src/tools/rtc";

describe("DS1307 time registers", () => {
  const sunday = new Date(2026, 11, 20, 13, 45, 9);

  it("encodes seven BCD registers (Monday = 1 ... Sunday = 7, clock running)", () => {
    expect([...encodeDs1307Time(sunday)]).toEqual([0x09, 0x45, 0x13, 0x07, 0x20, 0x12, 0x26]);
    expect(encodeDs1307Time(new Date(2026, 11, 21, 0, 0, 0))[3]).toBe(0x01); // Monday
  });

  it("supports the 12-hour mode with the PM bit", () => {
    expect(encodeDs1307Time(sunday, { hours12: true })[2]).toBe(0x61); // 1 PM
    expect(encodeDs1307Time(new Date(2026, 0, 1, 0, 30, 0), { hours12: true })[2]).toBe(0x52); // 12 AM
    expect(encodeDs1307Time(new Date(2026, 0, 1, 12, 0, 0), { hours12: true })[2]).toBe(0x72); // 12 PM
  });

  it("decodes what it encoded, in both modes", () => {
    const expected = {
      second: 9,
      minute: 45,
      hour: 13,
      weekday: 7,
      day: 20,
      month: 12,
      year: 2026,
    };
    expect(decodeDs1307Time(encodeDs1307Time(sunday))).toEqual(expected);
    expect(decodeDs1307Time(encodeDs1307Time(sunday, { hours12: true }))).toEqual(expected);
  });

  it("ignores the clock-halt bit when decoding seconds", () => {
    expect(
      decodeDs1307Time(Uint8Array.from([0x89, 0x45, 0x13, 0x07, 0x20, 0x12, 0x26])).second,
    ).toBe(9);
  });
});
