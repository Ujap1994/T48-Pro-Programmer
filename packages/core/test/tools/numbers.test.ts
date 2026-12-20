import { describe, expect, it } from "vitest";
import {
  CalcError,
  asciiToBytes,
  bcdDecode,
  bcdEncode,
  bytesToAscii,
  evaluate,
  formatInteger,
  fromBytes,
  parseInteger,
  swapEndian,
  toBytes,
  wrap,
} from "../../src/tools/numbers";

const u = (bits: 8 | 16 | 32 | 64) => ({ bits, signed: false });

describe("parseInteger", () => {
  it.each([
    ["0xFF", 255n],
    ["0b1010_1010", 170n],
    ["0o17", 15n],
    ["1_000", 1000n],
    ["'A'", 65n],
    ["-5", -5n],
    ["  42 ", 42n],
  ])("%s -> %s", (text, expected) => {
    expect(parseInteger(text)).toBe(expected);
  });

  it.each(["", "0x", "0b2", "12ab", "'AB'", "--1", "1.5", "0x" + "F".repeat(200)])(
    "rejects %j",
    (text) => {
      expect(() => parseInteger(text)).toThrow(CalcError);
    },
  );
});

describe("formatInteger / wrap", () => {
  it("shows signed decimals as negative and the other bases as the two's-complement pattern", () => {
    expect(formatInteger(-1n, { base: 16, bits: 8, signed: true })).toBe("FF");
    expect(formatInteger(-1n, { base: 10, bits: 8, signed: true })).toBe("-1");
    expect(formatInteger(255n, { base: 10, bits: 8, signed: true })).toBe("-1");
    expect(formatInteger(255n, { base: 10, bits: 8, signed: false })).toBe("255");
  });

  it("pads binary and hexadecimal to the width and can group them", () => {
    expect(formatInteger(5n, { base: 2, bits: 8, signed: false })).toBe("00000101");
    expect(formatInteger(5n, { base: 2, bits: 8, signed: false, group: true })).toBe("0000 0101");
    expect(formatInteger(0xabn, { base: 16, bits: 32, signed: false })).toBe("000000AB");
    expect(formatInteger(8n, { base: 8, bits: 16, signed: false })).toBe("10");
  });

  it("wraps to the width", () => {
    expect(wrap(256n, 8, false)).toBe(0n);
    expect(wrap(128n, 8, true)).toBe(-128n);
    expect(wrap(-1n, 16, false)).toBe(0xffffn);
    expect(wrap(2n ** 64n + 5n, 64, false)).toBe(5n);
  });
});

describe("bytes, endianness, BCD, ASCII", () => {
  it("converts to and from bytes in both byte orders", () => {
    expect([...toBytes(0x12345678n, 32, "le")]).toEqual([0x78, 0x56, 0x34, 0x12]);
    expect([...toBytes(0x12345678n, 32, "be")]).toEqual([0x12, 0x34, 0x56, 0x78]);
    expect(fromBytes(Uint8Array.from([0x78, 0x56, 0x34, 0x12]), "le", false)).toBe(0x12345678n);
    expect(fromBytes(Uint8Array.from([0xff, 0xfe]), "be", true)).toBe(-2n);
    expect(swapEndian(0x1234n, 16)).toBe(0x3412n);
    expect(swapEndian(0x11223344n, 32)).toBe(0x44332211n);
  });

  it("encodes and decodes BCD and rejects invalid nibbles", () => {
    expect(bcdEncode(59n)).toBe(0x59n);
    expect(bcdEncode(2026n)).toBe(0x2026n);
    expect(bcdDecode(0x59n)).toBe(59n);
    expect(() => bcdDecode(0x5an)).toThrow(CalcError);
    expect(() => bcdEncode(-1n)).toThrow(CalcError);
  });

  it("maps bytes to printable ASCII and back, rejecting characters above U+00FF", () => {
    expect(bytesToAscii(Uint8Array.from([0x48, 0x69, 0x00, 0xff]))).toBe("Hi..");
    expect([...asciiToBytes("Hi")]).toEqual([0x48, 0x69]);
    expect([...asciiToBytes("é")]).toEqual([0xe9]);
    expect(() => asciiToBytes("€")).toThrow(CalcError);
  });
});

describe("evaluate", () => {
  it("applies C-like precedence and wraps the result to the width", () => {
    expect(evaluate("0xFF & (1 << 4)", u(32))).toBe(16n);
    expect(evaluate("1 + 2 * 3", u(8))).toBe(7n);
    expect(evaluate("0xF0 | 0x0F ^ 0xFF", u(8))).toBe(0xf0n | (0x0fn ^ 0xffn));
    expect(evaluate("~0", u(8))).toBe(255n);
    expect(evaluate("~0", { bits: 8, signed: true })).toBe(-1n);
    expect(evaluate("255 + 1", u(8))).toBe(0n);
    expect(evaluate("7 % 4", u(8))).toBe(3n);
    expect(evaluate("-7 / 2", { bits: 8, signed: true })).toBe(-3n);
    expect(evaluate("0x100 >> 4", u(16))).toBe(0x10n);
    expect(evaluate("'A' + 1", u(8))).toBe(66n);
  });

  it("handles shifts at or beyond the width and the signed minimum", () => {
    expect(evaluate("1 << 40", u(32))).toBe(0n);
    expect(evaluate("-(-128)", { bits: 8, signed: true })).toBe(-128n);
    expect(evaluate("1 << 4096", u(64))).toBe(0n);
  });

  it("offers rotate, swap and BCD helpers", () => {
    expect(evaluate("rol(0x81, 1)", u(8))).toBe(0x03n);
    expect(evaluate("ror(0x81, 1)", u(8))).toBe(0xc0n);
    expect(evaluate("swap(0x1234)", u(16))).toBe(0x3412n);
    expect(evaluate("bcd(59)", u(8))).toBe(0x59n);
    expect(evaluate("unbcd(0x59)", u(8))).toBe(59n);
  });

  it("rejects bad input with a CalcError and never evaluates code", () => {
    for (const bad of [
      "1/0",
      "1 % 0",
      "process.exit()",
      "a b",
      "1 +",
      "(1",
      "0x",
      "1 << -1",
      "1 << 100000",
      "foo(1)",
      "1 2",
      ")",
      "",
      "1 +* 2",
      "x".repeat(5000),
      "9".repeat(5000),
    ]) {
      expect(() => evaluate(bad, u(32)), bad.slice(0, 20)).toThrow(CalcError);
    }
  });
});
