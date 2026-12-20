import { describe, expect, it } from "vitest";
import { saveName } from "../src/renderer/lib/save-name";
import { asciiKey, nextCursor, selectionRange, typeNibble } from "../src/renderer/lib/editor-view";

describe("typeNibble", () => {
  it("replaces the high or the low nibble of a byte", () => {
    expect(typeNibble(0x00, 0, "A")).toBe(0xa0);
    expect(typeNibble(0xa0, 1, "b")).toBe(0xab);
    expect(typeNibble(0xff, 0, "0")).toBe(0x0f);
    expect(typeNibble(0xff, 1, "0")).toBe(0xf0);
  });

  it("ignores everything that is not a hexadecimal digit", () => {
    for (const key of ["g", " ", "Enter", "", "AB", "é"])
      expect(typeNibble(0x12, 0, key)).toBeUndefined();
  });
});

describe("asciiKey", () => {
  it("maps printable single characters to their byte value", () => {
    expect(asciiKey("A")).toBe(0x41);
    expect(asciiKey(" ")).toBe(0x20);
    expect(asciiKey("é")).toBe(0xe9);
    expect(asciiKey("€")).toBeUndefined();
    expect(asciiKey("Enter")).toBeUndefined();
    expect(asciiKey("Backspace")).toBeUndefined();
  });
});

describe("selectionRange", () => {
  it("normalizes the order and includes both ends", () => {
    expect(selectionRange(10, 4)).toEqual({ start: 4, end: 10, length: 7 });
    expect(selectionRange(4, 10)).toEqual({ start: 4, end: 10, length: 7 });
    expect(selectionRange(5, 5)).toEqual({ start: 5, end: 5, length: 1 });
  });
});

describe("nextCursor", () => {
  const move = (offset: number, key: Parameters<typeof nextCursor>[1], length = 100) =>
    nextCursor(offset, key, length, 16);

  it("moves by one byte, one row and one page", () => {
    expect(move(20, "ArrowRight")).toBe(21);
    expect(move(20, "ArrowLeft")).toBe(19);
    expect(move(20, "ArrowDown")).toBe(36);
    expect(move(20, "ArrowUp")).toBe(4);
    expect(move(20, "PageDown")).toBe(99);
    expect(move(90, "PageUp")).toBe(0);
  });

  it("jumps to the start and end of the row", () => {
    expect(move(21, "Home")).toBe(16);
    expect(move(21, "End")).toBe(31);
    expect(move(97, "End")).toBe(99); // the last row is shorter
  });

  it("never leaves the buffer", () => {
    expect(move(0, "ArrowLeft")).toBe(0);
    expect(move(99, "ArrowRight")).toBe(99);
    expect(move(5, "ArrowUp")).toBe(5); // already in the first row
    expect(move(95, "ArrowDown")).toBe(99);
    expect(nextCursor(0, "ArrowRight", 0, 16)).toBe(0);
  });
});

describe("saveName", () => {
  it("swaps the extension for the chosen format", () => {
    expect(saveName("24LC64.bin", "ihex")).toBe("24LC64.hex");
    expect(saveName("firmware.hex", "bin")).toBe("firmware.bin");
    expect(saveName("dump", "srec")).toBe("dump.srec");
    expect(saveName("a.b.c.bin", "srec")).toBe("a.b.c.srec");
    expect(saveName("", "bin")).toBe("data.bin");
  });
});
