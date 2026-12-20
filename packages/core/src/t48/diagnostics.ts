/**
 * Diagnostic messages of the T48: supply rails, pin levels and the pin drivers.
 * Derived from minipro's `t48.c` (GPL-3.0-or-later). The measure and read-pins replies were checked against
 * a real device (firmware 00.1.35); the driver tables and request lengths against the reference tool.
 */
import { ProtocolError } from "./errors";

/** Command bytes (first byte of the request). */
export const DiagCmd = {
  RESET_PIN_DRIVERS: 0x2d,
  SET_VCC_PIN: 0x2e,
  SET_VPP_PIN: 0x2f,
  SET_GND_PIN: 0x30,
  SET_PULLUPS: 0x31,
  SET_PULLDOWNS: 0x32,
  MEASURE_VOLTAGES: 0x33,
  READ_PINS: 0x35,
  SET_OUT: 0x36,
} as const;

/** Pins of the ZIF socket. */
export const ZIF_PINS = 48;
/** All readable pins: the ZIF socket plus the ICSP / J pins. */
export const ALL_PINS = 56;

export const MEASURE_REPLY_BYTES = 24;
/** The real reply has 16 bytes (8 header, 8 pin bytes); the last pin bit is in byte 14. */
export const READ_PINS_MIN_REPLY_BYTES = 15;

/** One pin driver of the programmer: where its bit sits in the driver request. */
export interface PinDriver {
  /** Pin number as the reference tool counts them (1 = ZIF pin 1). */
  pin: number;
  byte: number;
  mask: number;
}

// prettier-ignore
const d = (pin: number, byte: number, mask: number): PinDriver => ({ pin, byte, mask });

/** The 17 VPP pin drivers. */
export const VPP_PINS: readonly PinDriver[] = [
  d(31, 8, 0x01),
  d(30, 8, 0x02),
  d(10, 8, 0x04),
  d(9, 8, 0x08),
  d(4, 8, 0x10),
  d(3, 8, 0x20),
  d(2, 8, 0x40),
  d(1, 8, 0x80),
  d(32, 9, 0x01),
  d(33, 9, 0x02),
  d(34, 9, 0x04),
  d(36, 9, 0x08),
  d(37, 9, 0x10),
  d(38, 9, 0x20),
  d(39, 9, 0x40),
  d(40, 9, 0x80),
  d(41, 12, 0x01),
];

/** The 34 VCC pin drivers. */
export const VCC_PINS: readonly PinDriver[] = [
  d(1, 8, 0x01),
  d(2, 8, 0x02),
  d(3, 8, 0x04),
  d(4, 8, 0x08),
  d(5, 8, 0x10),
  d(6, 8, 0x20),
  d(7, 8, 0x40),
  d(8, 8, 0x80),
  d(9, 9, 0x80),
  d(10, 9, 0x40),
  d(11, 9, 0x20),
  d(12, 9, 0x10),
  d(13, 9, 0x08),
  d(14, 9, 0x04),
  d(15, 9, 0x02),
  d(16, 9, 0x01),
  d(25, 10, 0x01),
  d(26, 10, 0x02),
  d(27, 10, 0x04),
  d(28, 10, 0x08),
  d(29, 10, 0x10),
  d(30, 10, 0x20),
  d(31, 10, 0x40),
  d(32, 10, 0x80),
  d(33, 11, 0x01),
  d(34, 11, 0x02),
  d(35, 11, 0x04),
  d(36, 11, 0x08),
  d(37, 11, 0x10),
  d(38, 11, 0x20),
  d(39, 11, 0x40),
  d(40, 11, 0x80),
  d(53, 16, 0x01),
  d(54, 16, 0x02),
];

/** The 35 GND pin drivers. */
export const GND_PINS: readonly PinDriver[] = [
  d(1, 8, 0x80),
  d(2, 8, 0x40),
  d(3, 8, 0x20),
  d(4, 8, 0x10),
  d(5, 8, 0x08),
  d(6, 8, 0x04),
  d(7, 8, 0x02),
  d(8, 8, 0x01),
  d(9, 9, 0x80),
  d(10, 9, 0x40),
  d(11, 9, 0x20),
  d(12, 9, 0x10),
  d(13, 9, 0x08),
  d(14, 9, 0x04),
  d(15, 9, 0x02),
  d(16, 9, 0x01),
  d(18, 10, 0x80),
  d(20, 10, 0x40),
  d(25, 10, 0x20),
  d(27, 10, 0x10),
  d(29, 10, 0x08),
  d(30, 10, 0x04),
  d(31, 10, 0x02),
  d(32, 10, 0x01),
  d(33, 11, 0x80),
  d(34, 11, 0x40),
  d(35, 11, 0x20),
  d(36, 11, 0x10),
  d(37, 11, 0x08),
  d(38, 11, 0x04),
  d(39, 11, 0x02),
  d(40, 11, 0x01),
  d(46, 16, 0x01),
  d(48, 16, 0x02),
  d(56, 16, 0x04),
];

/** The programmer's supply rails in volts (not the voltages at the chip). */
export interface Rails {
  vpp: number;
  usb: number;
  vcc: number;
  vccio: number;
}

/** One reading of all pins. `levels[0]` is pin 1; `true` = high. */
export interface PinSample {
  overcurrent: boolean;
  levels: boolean[];
}

const le16 = (b: Uint8Array, at: number): number => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);

export function buildMeasureRequest(): Uint8Array {
  const msg = new Uint8Array(16);
  msg[0] = DiagCmd.MEASURE_VOLTAGES;
  return msg;
}

/**
 * Same integer arithmetic as the reference tool, in hundredths of a volt. The VCC rail is clamped at 0: the
 * reference's `- 0x14` would wrap around on an unsigned integer.
 */
export function parseMeasureReply(reply: Uint8Array): Rails {
  if (reply.length < MEASURE_REPLY_BYTES) {
    throw new ProtocolError(
      `The voltage reply has ${reply.length} bytes, expected ${MEASURE_REPLY_BYTES}.`,
    );
  }
  const vpp = Math.floor((le16(reply, 8) * 0xf78) / 0x1000);
  const usb = Math.floor((le16(reply, 12) * 0xccf6) / 0x27000);
  const vcc = Math.max(0, Math.floor((le16(reply, 16) * 0xb32e) / 0x27000) - 0x14);
  const vccio = Math.floor((le16(reply, 20) * 0x294) / 0x1000);
  return { vpp: vpp / 100, usb: usb / 100, vcc: vcc / 100, vccio: vccio / 100 };
}

export function buildReadPinsRequest(): Uint8Array {
  const msg = new Uint8Array(8);
  msg[0] = DiagCmd.READ_PINS;
  return msg;
}

export function parseReadPinsReply(reply: Uint8Array): PinSample {
  if (reply.length < READ_PINS_MIN_REPLY_BYTES) {
    throw new ProtocolError(
      `The pin reply has ${reply.length} bytes, expected at least ${READ_PINS_MIN_REPLY_BYTES}.`,
    );
  }
  const levels = Array.from(
    { length: ALL_PINS },
    (_, i) => (((reply[8 + (i >> 3)] ?? 0) >> (i & 7)) & 1) === 1,
  );
  return { overcurrent: (reply[1] ?? 0) !== 0, levels };
}

/**
 * Reset (`0x2d`), pull-ups (`0x31`) and pull-downs (`0x32`) are 48 bytes; a pin driver request is 64 bytes
 * with the pin's mask in its byte. The reference tool also sends some of them with 10 bytes: pass `length`.
 */
export function buildDriverRequest(
  cmd: number,
  pin?: PinDriver,
  length = pin ? 64 : 48,
): Uint8Array {
  const msg = new Uint8Array(length);
  msg[0] = cmd;
  if (pin) msg[pin.byte] = pin.mask;
  return msg;
}

/** Drives one pin to a level (`pin` counts from 1). */
export function buildSetOut(pin: number, level: boolean): Uint8Array {
  const msg = new Uint8Array(8);
  msg[0] = DiagCmd.SET_OUT;
  msg[1] = level ? 1 : 0;
  msg[4] = pin - 1;
  return msg;
}
