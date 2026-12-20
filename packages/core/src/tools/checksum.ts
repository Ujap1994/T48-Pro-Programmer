import { md5, sha1 } from "@noble/hashes/legacy";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";

export interface CrcParams {
  width: 8 | 16 | 32;
  poly: number;
  init: number;
  refin: boolean;
  refout: boolean;
  xorout: number;
}

/** Common CRC variants (Rocksoft model). Check values are those of the ASCII text "123456789". */
export const CRC_ALGORITHMS: Readonly<Record<string, CrcParams>> = {
  crc8: { width: 8, poly: 0x07, init: 0x00, refin: false, refout: false, xorout: 0x00 },
  "crc8-maxim": { width: 8, poly: 0x31, init: 0x00, refin: true, refout: true, xorout: 0x00 },
  "crc16-arc": { width: 16, poly: 0x8005, init: 0x0000, refin: true, refout: true, xorout: 0x0000 },
  "crc16-ccitt-false": {
    width: 16,
    poly: 0x1021,
    init: 0xffff,
    refin: false,
    refout: false,
    xorout: 0x0000,
  },
  "crc16-xmodem": {
    width: 16,
    poly: 0x1021,
    init: 0x0000,
    refin: false,
    refout: false,
    xorout: 0x0000,
  },
  "crc16-modbus": {
    width: 16,
    poly: 0x8005,
    init: 0xffff,
    refin: true,
    refout: true,
    xorout: 0x0000,
  },
  crc32: {
    width: 32,
    poly: 0x04c11db7,
    init: 0xffffffff,
    refin: true,
    refout: true,
    xorout: 0xffffffff,
  },
  crc32c: {
    width: 32,
    poly: 0x1edc6f41,
    init: 0xffffffff,
    refin: true,
    refout: true,
    xorout: 0xffffffff,
  },
  "crc32-mpeg2": {
    width: 32,
    poly: 0x04c11db7,
    init: 0xffffffff,
    refin: false,
    refout: false,
    xorout: 0x00000000,
  },
};

const tables = new Map<string, Uint32Array>();

function reflect(value: number, bits: number): number {
  let result = 0;
  for (let i = 0; i < bits; i++) if (value & (1 << i)) result |= 1 << (bits - 1 - i);
  return result >>> 0;
}

function tableFor(name: string, p: CrcParams): Uint32Array {
  let table = tables.get(name);
  if (table) return table;
  table = new Uint32Array(256);
  const top = 2 ** (p.width - 1);
  const mask = p.width === 32 ? 0xffffffff : (1 << p.width) - 1;
  for (let byte = 0; byte < 256; byte++) {
    let reg = (byte << (p.width - 8)) >>> 0;
    for (let bit = 0; bit < 8; bit++)
      reg = ((reg & top ? (reg << 1) ^ p.poly : reg << 1) & mask) >>> 0;
    table[byte] = reg;
  }
  tables.set(name, table);
  return table;
}

export function crc(name: string, data: Uint8Array): number {
  const p = CRC_ALGORITHMS[name];
  if (!p) throw new Error(`Unknown checksum algorithm "${name}".`);
  const table = tableFor(name, p);
  const mask = p.width === 32 ? 0xffffffff : (1 << p.width) - 1;
  let reg = p.init >>> 0;
  for (const raw of data) {
    const byte = p.refin ? reflect(raw, 8) : raw;
    const index = ((reg >>> (p.width - 8)) ^ byte) & 0xff;
    reg = (((reg << 8) & mask) ^ table[index]!) >>> 0;
  }
  if (p.refout) reg = reflect(reg, p.width);
  return (reg ^ p.xorout) >>> 0;
}

export function sum8(data: Uint8Array): number {
  let s = 0;
  for (const b of data) s = (s + b) & 0xff;
  return s;
}

export function sum16(data: Uint8Array): number {
  let s = 0;
  for (const b of data) s = (s + b) & 0xffff;
  return s;
}

export function xor8(data: Uint8Array): number {
  let x = 0;
  for (const b of data) x ^= b;
  return x;
}

export type HashName = "md5" | "sha1" | "sha256";

export function hash(name: HashName, data: Uint8Array): string {
  switch (name) {
    case "md5":
      return bytesToHex(md5(data));
    case "sha1":
      return bytesToHex(sha1(data));
    case "sha256":
      return bytesToHex(sha256(data));
  }
}

const hex = (value: number, width: number): string => value.toString(16).padStart(width / 4, "0");

/** Every checksum the app shows, as lower-case hexadecimal text. */
export function allChecksums(data: Uint8Array): { name: string; value: string }[] {
  return [
    ...Object.entries(CRC_ALGORITHMS).map(([name, p]) => ({
      name,
      value: hex(crc(name, data), p.width),
    })),
    { name: "sum8", value: hex(sum8(data), 8) },
    { name: "sum16", value: hex(sum16(data), 16) },
    { name: "xor8", value: hex(xor8(data), 8) },
    { name: "md5", value: hash("md5", data) },
    { name: "sha1", value: hash("sha1", data) },
    { name: "sha256", value: hash("sha256", data) },
  ];
}
