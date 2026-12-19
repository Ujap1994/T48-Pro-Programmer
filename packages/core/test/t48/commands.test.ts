import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import {
  buildBeginTransaction,
  buildEndTransaction,
  buildReadBlock,
  buildStatusRequest,
  buildVersionRequest,
  parseStatus,
  parseVersionResponse,
} from "../../src/t48/commands";
import { parseTrace } from "../../src/transport/trace";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
const fixture = parseTrace(
  readFileSync(
    fileURLToPath(new URL("../fixtures/read-24lc64.trace.jsonl", import.meta.url)),
    "utf8",
  ),
);
const recorded = (index: number): string => fixture.entries[index]!.hex;
const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../../data/chips.json", import.meta.url))),
);
const lc64 = db.get("MICROCHIP memory/24LC64")!;

describe("message builders match the bytes recorded from the real device", () => {
  it("version request", () => {
    expect(hex(buildVersionRequest())).toBe(recorded(0));
  });

  it("begin transaction for the 24LC64 (all 64 bytes)", () => {
    expect(hex(buildBeginTransaction(lc64))).toBe(recorded(2));
  });

  it("status request and end transaction", () => {
    expect(hex(buildStatusRequest())).toBe(recorded(3));
    expect(hex(buildEndTransaction())).toBe(recorded(fixture.entries.length - 1));
  });

  it("read block at address 0 and 0x80", () => {
    expect(hex(buildReadBlock(0, 128))).toBe(recorded(5));
    expect(hex(buildReadBlock(0x80, 128))).toBe(recorded(9));
  });
});

describe("parseVersionResponse", () => {
  it("decodes model, firmware, voltage and speed from the recorded response", () => {
    const info = parseVersionResponse(Buffer.from(recorded(1), "hex"));
    expect(info).toMatchObject({
      model: "T48",
      firmware: "00.1.35",
      firmwareNumeric: 0x123,
      bootloader: false,
      usbSpeedMbps: 480,
    });
    expect(info.supplyVoltage).toBeCloseTo(5.13, 2);
  });

  it("never exposes serial number or device code", () => {
    const info = parseVersionResponse(Buffer.from(recorded(1), "hex"));
    expect(JSON.stringify(info)).not.toMatch(/serial|deviceCode/i);
  });

  it("recognises bootloader mode (firmware minor 0) and rejects other programmers", () => {
    const bytes = Buffer.from(recorded(1), "hex");
    bytes[4] = 0;
    expect(parseVersionResponse(bytes).bootloader).toBe(true);
    bytes[6] = 5; // TL866II+
    expect(() => parseVersionResponse(bytes)).toThrow(/not a T48/i);
  });
});

describe("parseStatus", () => {
  it("reads the overcurrent flag from byte 12 and the verify result", () => {
    const quiet = parseStatus(new Uint8Array(32));
    expect(quiet).toEqual({ overcurrent: false, error: 0, address: 0, c1: 0, c2: 0 });
    const bytes = new Uint8Array(32);
    bytes[0] = 1;
    bytes[2] = 0x34;
    bytes[3] = 0x12;
    bytes[4] = 0x78;
    bytes[5] = 0x56;
    bytes[8] = 0x10;
    bytes[12] = 1;
    expect(parseStatus(bytes)).toEqual({
      overcurrent: true,
      error: 1,
      address: 0x10,
      c1: 0x1234,
      c2: 0x5678,
    });
  });
});
