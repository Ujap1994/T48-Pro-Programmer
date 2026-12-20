import { describe, expect, it } from "vitest";
import {
  ALL_PINS,
  DiagCmd,
  GND_PINS,
  VCC_PINS,
  VPP_PINS,
  ZIF_PINS,
  buildDriverRequest,
  buildMeasureRequest,
  buildReadPinsRequest,
  buildSetOut,
  parseMeasureReply,
  parseReadPinsReply,
} from "../../src/t48/diagnostics";
import { T48Device } from "../../src/t48/device";
import { DeviceLostError, ProtocolError } from "../../src/t48/errors";
import type { Transport } from "../../src/transport/transport";

const bytes = (hex: string): Uint8Array =>
  Uint8Array.from((hex.replace(/\s+/g, "").match(/../g) ?? []).map((h) => parseInt(h, 16)));

/** Replies recorded from a real T48 (firmware 00.1.35), idle, 24LC64 in the socket. */
const REAL_MEASURE = bytes(
  "33 01 10 00 23 01 07 00 88 04 00 00 e2 05 00 00 e4 04 00 00 f1 07 00 00",
);
const REAL_PINS = bytes("35 00 10 00 23 01 07 00 00 00 00 00 00 00 00 00");
/** Sanitized version reply from the recorded traces. */
const VERSION = bytes(
  "0001300023010700323032352d30352d333031343a32360000000000000000000000000000000000000000000000000000000000000000001a060000010000",
);

describe("measure voltages", () => {
  it("parses the real reply: USB 4.94 V, VPP rail 11.21 V, VCC rail 3.39 V, VCCIO 3.27 V", () => {
    expect(parseMeasureReply(REAL_MEASURE)).toEqual({
      vpp: 11.21,
      usb: 4.94,
      vcc: 3.39,
      vccio: 3.27,
    });
  });

  it("never reports a negative VCC (the reference arithmetic would underflow)", () => {
    const reply = Uint8Array.from(REAL_MEASURE);
    reply[16] = 0;
    reply[17] = 0;
    expect(parseMeasureReply(reply).vcc).toBe(0);
  });

  it("gives finite numbers for a garbage reply and rejects a short one", () => {
    const rails = parseMeasureReply(new Uint8Array(24).fill(0xff));
    for (const v of Object.values(rails)) expect(Number.isFinite(v)).toBe(true);
    expect(() => parseMeasureReply(new Uint8Array(23))).toThrow(ProtocolError);
    expect(() => parseMeasureReply(new Uint8Array(0))).toThrow(ProtocolError);
  });

  it("sends 0x33 in a 16-byte request, like the reference tool", () => {
    const request = buildMeasureRequest();
    expect(request).toHaveLength(16);
    expect(request[0]).toBe(DiagCmd.MEASURE_VOLTAGES);
    expect(request.slice(1).every((b) => b === 0)).toBe(true);
  });
});

describe("read pins", () => {
  it("parses the real reply: 56 pins, all low, no over-current", () => {
    const sample = parseReadPinsReply(REAL_PINS);
    expect(sample.levels).toHaveLength(ALL_PINS);
    expect(sample.levels.every((l) => !l)).toBe(true);
    expect(sample.overcurrent).toBe(false);
  });

  it("maps bits to pins (pin 1 = bit 0 of byte 8) and byte 1 to over-current", () => {
    const reply = Uint8Array.from(REAL_PINS);
    reply[1] = 1;
    reply[8] = 0x01; // pin 1
    reply[9] = 0x80; // pin 16
    reply[14] = 0x80; // pin 56
    const sample = parseReadPinsReply(reply);
    expect(sample.overcurrent).toBe(true);
    const high = sample.levels.flatMap((l, i) => (l ? [i + 1] : []));
    expect(high).toEqual([1, 16, 56]);
  });

  it("rejects replies that are too short", () => {
    expect(() => parseReadPinsReply(new Uint8Array(14))).toThrow(ProtocolError);
    expect(() => parseReadPinsReply(new Uint8Array(0))).toThrow(ProtocolError);
    expect(parseReadPinsReply(new Uint8Array(15)).levels).toHaveLength(ALL_PINS);
  });

  it("sends 0x35 in an 8-byte request", () => {
    const request = buildReadPinsRequest();
    expect(request).toHaveLength(8);
    expect(request[0]).toBe(DiagCmd.READ_PINS);
  });
});

describe("pin driver requests", () => {
  it("reset and pulls are 48 bytes with only the command set", () => {
    for (const cmd of [DiagCmd.RESET_PIN_DRIVERS, DiagCmd.SET_PULLUPS, DiagCmd.SET_PULLDOWNS]) {
      const request = buildDriverRequest(cmd);
      expect(request).toHaveLength(48);
      expect(request[0]).toBe(cmd);
      expect(request.slice(1).every((b) => b === 0)).toBe(true);
    }
  });

  it("a pin driver is 64 bytes with the pin's mask in its byte; the length can be chosen", () => {
    const pin = VPP_PINS[7]!; // pin 1: byte 8, mask 0x80
    const request = buildDriverRequest(DiagCmd.SET_VPP_PIN, pin);
    expect(request).toHaveLength(64);
    expect([request[0], request[pin.byte]]).toEqual([DiagCmd.SET_VPP_PIN, pin.mask]);
    expect(request.filter((b) => b !== 0)).toHaveLength(2);
    expect(buildDriverRequest(DiagCmd.SET_GND_PIN, GND_PINS[0], 10)).toHaveLength(10);
    expect(buildDriverRequest(DiagCmd.RESET_PIN_DRIVERS, undefined, 10)).toHaveLength(10);
  });

  it("set-out is 8 bytes: level in byte 1, zero-based pin index in byte 4", () => {
    expect([...buildSetOut(1, true)]).toEqual([0x36, 1, 0, 0, 0, 0, 0, 0]);
    expect([...buildSetOut(48, false)]).toEqual([0x36, 0, 0, 0, 47, 0, 0, 0]);
  });
});

describe("pin tables (from the reference tool)", () => {
  it("have 17 VPP, 34 VCC and 35 GND drivers, no pin above 56 and no duplicate", () => {
    expect([VPP_PINS.length, VCC_PINS.length, GND_PINS.length]).toEqual([17, 34, 35]);
    for (const table of [VPP_PINS, VCC_PINS, GND_PINS]) {
      expect(table.every((p) => p.pin >= 1 && p.pin <= ALL_PINS)).toBe(true);
      expect(new Set(table.map((p) => p.pin)).size).toBe(table.length);
      expect(table.every((p) => p.byte >= 8 && p.byte <= 16 && p.mask > 0 && p.mask <= 0x80)).toBe(
        true,
      );
    }
    expect(ZIF_PINS).toBe(48);
  });

  it("reference index 7 of VPP and 0 of VCC and GND are pin 1 (used by the protection tests)", () => {
    expect([VPP_PINS[7]!.pin, VCC_PINS[0]!.pin, GND_PINS[0]!.pin]).toEqual([1, 1, 1]);
  });
});

/** A scripted programmer: answers the reads in order and records every write. */
function scripted(replies: Uint8Array[]) {
  const writes: { endpoint: number; data: Uint8Array }[] = [];
  const queue = [...replies];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    write: async (endpoint, data) => {
      writes.push({ endpoint, data: Uint8Array.from(data) });
    },
    read: async () => {
      const next = queue.shift();
      if (!next) throw new Error("no reply scripted");
      return next;
    },
  };
  return { transport, writes };
}

describe("T48Device diagnostics", () => {
  it("measureRails and readPins send the requests on the command endpoint and parse the replies", async () => {
    const { transport, writes } = scripted([VERSION, REAL_MEASURE, REAL_PINS]);
    const device = await T48Device.connect(transport);
    expect((await device.measureRails()).usb).toBe(4.94);
    expect((await device.readPins()).overcurrent).toBe(false);
    expect(writes.map((w) => [w.endpoint, w.data.length, w.data[0]])).toEqual([
      [0x01, 5, 0x00],
      [0x01, 16, 0x33],
      [0x01, 8, 0x35],
    ]);
  });

  it("setPulls, resetPinDrivers and sendDriver only write", async () => {
    const { transport, writes } = scripted([VERSION]);
    const device = await T48Device.connect(transport);
    await device.setPulls("up");
    await device.setPulls("down");
    await device.resetPinDrivers();
    await device.sendDriver(buildDriverRequest(DiagCmd.SET_VCC_PIN, VCC_PINS[0]));
    expect(writes.slice(1).map((w) => [w.endpoint, w.data.length, w.data[0]])).toEqual([
      [0x01, 48, 0x31],
      [0x01, 48, 0x32],
      [0x01, 48, 0x2d],
      [0x01, 64, 0x2e],
    ]);
  });

  it("turns a transport failure into DeviceLostError", async () => {
    const { transport } = scripted([VERSION]); // no reply for the measure request
    const device = await T48Device.connect(transport);
    await expect(device.measureRails()).rejects.toBeInstanceOf(DeviceLostError);
  });
});
