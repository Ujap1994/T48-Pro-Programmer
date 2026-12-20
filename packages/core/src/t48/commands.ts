/**
 * T48 wire messages, derived from minipro's `t48.c` (GPL-3.0-or-later) and
 * verified byte for byte against traffic recorded from a real device.
 */
import type { ChipEntry } from "../chips/types";
import { NotAT48Error } from "./errors";

/** Command bytes (first byte of every request). */
export const Cmd = {
  VERSION: 0x00,
  BEGIN_TRANSACTION: 0x03,
  END_TRANSACTION: 0x04,
  WRITE_CODE: 0x0c,
  READ_ID: 0x05,
  READ_CODE: 0x0d,
  REQUEST_STATUS: 0x39,
} as const;

/** USB endpoints used by the T48. */
export const Endpoint = {
  /** Commands (host to device). */
  COMMAND_OUT: 0x01,
  /** Short answers (device to host). */
  REPLY_IN: 0x81,
  /** Block payload, device to host. */
  DATA_IN: 0x82,
  /** Block payload, host to device. */
  DATA_OUT: 0x02,
} as const;

const T48_DEVICE_TYPE = 7;
export const VERSION_REPLY_BYTES = 80;
export const STATUS_REPLY_BYTES = 32;
export const READ_ID_REPLY_BYTES = 32;

export interface DeviceInfo {
  model: "T48";
  /** Firmware as the vendor writes it, e.g. `00.1.35`. */
  firmware: string;
  firmwareNumeric: number;
  /** The programmer runs its bootloader instead of its firmware. */
  bootloader: boolean;
  /** USB supply voltage seen by the programmer, in volts. */
  supplyVoltage: number;
  usbSpeedMbps: number | null;
}

export interface DeviceStatus {
  overcurrent: boolean;
  /** Non-zero when the programmer's verify-while-writing found a difference. */
  error: number;
  address: number;
  /** Value read from the chip / expected value at `address` (when `error` is set). */
  c1: number;
  c2: number;
}

const le16 = (b: Uint8Array, at: number): number => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const le32 = (b: Uint8Array, at: number): number => (le16(b, at) | (le16(b, at + 2) << 16)) >>> 0;

function putLe(target: Uint8Array, at: number, value: number, bytes: number): void {
  for (let i = 0; i < bytes; i++) target[at + i] = Math.floor(value / 2 ** (8 * i)) & 0xff;
}

export function buildVersionRequest(): Uint8Array {
  return new Uint8Array(5);
}

export function parseVersionResponse(reply: Uint8Array): DeviceInfo {
  const deviceType = reply[6];
  if (deviceType !== T48_DEVICE_TYPE) {
    throw new NotAT48Error(
      `The connected programmer is not a T48 (device type ${String(deviceType)}).`,
    );
  }
  const minor = reply[4] ?? 0;
  const major = reply[5] ?? 0;
  const speed = reply[60];
  return {
    model: "T48",
    firmware: `00.${major}.${String(minor).padStart(2, "0")}`,
    firmwareNumeric: le16(reply, 4),
    bootloader: minor === 0,
    // Same integer arithmetic as the reference tool: ((raw * 0xccf6) / 0x27000) / 100.
    supplyVoltage: Math.floor((le32(reply, 56) * 0xccf6) / 0x27000) / 100,
    usbSpeedMbps: speed === 0 ? 12 : speed === 1 ? 480 : null,
  };
}

/** Protocols whose SPI clock the T48 lets the host choose: SPI 25xx (two variants) and AT45. */
const CLOCK_ADJUSTABLE_PROTOCOLS = new Set([0x03, 0x04, 0x0f]);
/** The T48 default SPI clock: 8 MHz (0 = 4, 1 = 8, 2 = 15, 3 = 30 MHz). */
export const DEFAULT_SPI_CLOCK = 0x01;

/** BEGIN_TRANSACTION for a regular (non bit-banged) chip. Powers the chip up. */
export function buildBeginTransaction(
  chip: ChipEntry,
  options: { icsp?: number; spiClock?: number } = {},
): Uint8Array {
  const msg = new Uint8Array(64);
  const volts = chip.voltages;
  msg[0] = Cmd.BEGIN_TRANSACTION;
  msg[1] = chip.protocolId & 0xff;
  msg[2] = chip.variant & 0xff;
  msg[3] = options.icsp ?? 0;
  putLe(msg, 4, volts, 2);
  msg[6] = chip.chipInfo & 0xff;
  msg[7] = chip.pinMap & 0xff;
  putLe(msg, 8, chip.dataSize, 2);
  putLe(msg, 10, chip.pageSize, 2);
  putLe(msg, 12, chip.pulseDelay, 2);
  putLe(msg, 14, chip.dataSize2, 2);
  putLe(msg, 16, chip.codeSize, 4);
  msg[20] = Math.floor(volts / 2 ** 16) & 0xff;
  if ((volts & 0xf0) === 0xf0) {
    msg[22] = volts & 0xff;
  } else {
    msg[21] = volts & 0x0f;
    msg[22] = volts & 0xf0;
  }
  if ((volts & 0x80000000) !== 0) msg[22] = Math.floor(volts / 2 ** 16) & 0x0f;
  if (CLOCK_ADJUSTABLE_PROTOCOLS.has(chip.protocolId)) {
    msg[24] = 1; // byte 28 only takes effect when this is 1
    msg[28] = options.spiClock ?? DEFAULT_SPI_CLOCK;
  }
  putLe(msg, 40, chip.packageDetails, 4);
  putLe(msg, 44, chip.readBuffer, 2);
  putLe(msg, 56, chip.flags, 4);
  return msg;
}

export function buildEndTransaction(): Uint8Array {
  const msg = new Uint8Array(8);
  msg[0] = Cmd.END_TRANSACTION;
  return msg;
}

export function buildReadIdRequest(): Uint8Array {
  const msg = new Uint8Array(8);
  msg[0] = Cmd.READ_ID;
  return msg;
}

export function buildStatusRequest(): Uint8Array {
  const msg = new Uint8Array(8);
  msg[0] = Cmd.REQUEST_STATUS;
  return msg;
}

function blockCommand(command: number, address: number, size: number): Uint8Array {
  const msg = new Uint8Array(8);
  msg[0] = command;
  putLe(msg, 2, size, 2);
  putLe(msg, 4, address, 4);
  return msg;
}

export const buildReadBlock = (address: number, size: number): Uint8Array =>
  blockCommand(Cmd.READ_CODE, address, size);

export const buildWriteBlock = (address: number, size: number): Uint8Array =>
  blockCommand(Cmd.WRITE_CODE, address, size);

export function parseStatus(reply: Uint8Array): DeviceStatus {
  return {
    overcurrent: (reply[12] ?? 0) !== 0,
    error: reply[0] ?? 0,
    address: le32(reply, 8),
    c1: le16(reply, 2),
    c2: le16(reply, 4),
  };
}
