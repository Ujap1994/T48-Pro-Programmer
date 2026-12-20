import { describe, expect, it } from "vitest";
import {
  CRC_ALGORITHMS,
  allChecksums,
  crc,
  hash,
  sum16,
  sum8,
  xor8,
} from "../../src/tools/checksum";

const text = (s: string) => new TextEncoder().encode(s);
const CHECK = text("123456789");

describe("CRC", () => {
  it.each([
    ["crc8", 0xf4],
    ["crc8-maxim", 0xa1],
    ["crc16-arc", 0xbb3d],
    ["crc16-ccitt-false", 0x29b1],
    ["crc16-xmodem", 0x31c3],
    ["crc16-modbus", 0x4b37],
    ["crc32", 0xcbf43926],
    ["crc32c", 0xe3069283],
    ["crc32-mpeg2", 0x0376e6e7],
  ])("%s of '123456789' is the standard check value", (name, expected) => {
    expect(crc(name, CHECK)).toBe(expected);
  });

  it("works on an empty buffer and knows all names", () => {
    expect(crc("crc32", new Uint8Array())).toBe(0);
    expect(Object.keys(CRC_ALGORITHMS)).toHaveLength(9);
  });

  it("rejects an unknown algorithm", () => {
    expect(() => crc("crc99", CHECK)).toThrow(/unknown/i);
  });
});

describe("simple sums", () => {
  it("adds modulo the width and xors", () => {
    expect(sum8(Uint8Array.from([0xff, 0x02]))).toBe(0x01);
    expect(sum16(Uint8Array.from([0xff, 0xff, 0x02]))).toBe(0x0200);
    expect(xor8(Uint8Array.from([0xf0, 0x0f, 0xff]))).toBe(0x00);
  });
});

describe("hashes", () => {
  it("matches the published test vectors for 'abc'", () => {
    expect(hash("md5", text("abc"))).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(hash("sha1", text("abc"))).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(hash("sha256", text("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("hashes an empty buffer", () => {
    expect(hash("md5", new Uint8Array())).toBe("d41d8cd98f00b204e9800998ecf8427e");
  });
});

describe("allChecksums", () => {
  it("lists every algorithm with hex values of the right width", () => {
    const all = Object.fromEntries(allChecksums(CHECK).map((c) => [c.name, c.value]));
    expect(all["crc32"]).toBe("cbf43926");
    expect(all["crc16-arc"]).toBe("bb3d");
    expect(all["crc8"]).toBe("f4");
    expect(all["md5"]).toBe("25f9e794323b453885f5181f1b624d0b");
    expect(all["sum8"]).toHaveLength(2);
    expect(all["sum16"]).toHaveLength(4);
  });
});
