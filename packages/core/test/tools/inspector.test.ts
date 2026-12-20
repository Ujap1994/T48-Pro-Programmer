import { describe, expect, it } from "vitest";
import { inspect } from "../../src/tools/inspector";

describe("inspect (data inspector)", () => {
  it("shows the same bytes as integers in both byte orders", () => {
    const v = inspect(Uint8Array.from([0x78, 0x56, 0x34, 0x12, 0, 0, 0, 0]), 0);
    expect(v.int8).toBe(120);
    expect(v.uint8).toBe(0x78);
    expect(v.uint16le).toBe(0x5678);
    expect(v.uint16be).toBe(0x7856);
    expect(v.uint32le).toBe(0x12345678);
    expect(v.uint32be).toBe(0x78563412);
    expect(v.int64le).toBe(0x12345678n);
  });

  it("shows signed values and floats", () => {
    expect(inspect(Uint8Array.from([0xff, 0xff]), 0).int16le).toBe(-1);
    expect(inspect(Uint8Array.from([0, 0, 0x80, 0x3f]), 0).float32le).toBe(1);
    expect(inspect(Uint8Array.from([0, 0, 0, 0, 0, 0, 0xf0, 0x3f]), 0).float64le).toBe(1);
  });

  it("leaves out what does not fit before the end and works at any offset", () => {
    const v = inspect(Uint8Array.from([1, 2, 3]), 2);
    expect(v.uint8).toBe(3);
    expect(v.uint16le).toBeUndefined();
    expect(v.uint32le).toBeUndefined();
    expect(v.int64le).toBeUndefined();
    expect(v.float32le).toBeUndefined();
    expect(inspect(Uint8Array.from([1, 2, 3]), 3).uint8).toBeUndefined();
    expect(inspect(new Uint8Array(), 0).ascii).toBe("");
  });

  it("shows up to eight bytes as ASCII", () => {
    expect(
      inspect(Uint8Array.from([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0, 0x21, 0x21, 0x21]), 0).ascii,
    ).toBe("Hello.!!");
  });
});
