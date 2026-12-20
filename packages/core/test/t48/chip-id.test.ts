import { describe, expect, it } from "vitest";
import { SimulatorTransport } from "../../src/simulator/simulator";
import { T48Device } from "../../src/t48/device";
import {
  ChipIdMismatchError,
  checkChipId,
  compareChipId,
  idByteCount,
  parseReadIdReply,
} from "../../src/t48/chip-id";
import { describeFailure } from "../../src/failure";
import { Recorder } from "../helpers/recorder";
import { testChips } from "../helpers/chips";

const bytes = (hex: string): Uint8Array =>
  Uint8Array.from((hex.replace(/\s+/g, "").match(/../g) ?? []).map((h) => parseInt(h, 16)));

describe("chip ID helpers (as the reference tool does them)", () => {
  it("idByteCount is the number of bytes the ID needs", () => {
    expect(idByteCount(0)).toBe(0);
    expect(idByteCount(0xff)).toBe(1);
    expect(idByteCount(0x100)).toBe(2);
    expect(idByteCount(0xbfc4)).toBe(2);
    expect(idByteCount(0xef4016)).toBe(3);
    expect(idByteCount(0x01008700)).toBe(4);
  });

  it("parseReadIdReply reads big-endian for types 1, 2, 5 and little-endian for 3 and 4", () => {
    expect(parseReadIdReply(bytes("01 00 ef 40 16 00"), 3)).toEqual({ type: 1, id: 0xef4016 });
    expect(parseReadIdReply(bytes("05 00 bf c4 00 00"), 2)).toEqual({ type: 5, id: 0xbfc4 });
    expect(parseReadIdReply(bytes("03 00 16 40 ef 00"), 3)).toEqual({ type: 3, id: 0xef4016 });
    expect(parseReadIdReply(bytes("01 00 01 00 87 00 ff"), 4)).toEqual({ type: 1, id: 0x01008700 });
    expect(parseReadIdReply(bytes("01 00 ff ff ff ff ff ff"), 9)).toEqual({
      type: 1,
      id: 0xffffffff,
    }); // capped at 4 bytes
    expect(parseReadIdReply(new Uint8Array(0), 2)).toEqual({ type: 0, id: 0 });
  });

  it("compareChipId: exact for types 1, 2 and 5; the low five revision bits are ignored for type 3; the rest never match", () => {
    expect(compareChipId(1, 0xef4016, 0xef4016)).toBe(true);
    expect(compareChipId(1, 0xef4016, 0xef4017)).toBe(false);
    expect(compareChipId(2, 0xbfc4, 0xbfc4)).toBe(true);
    expect(compareChipId(5, 0x1008c00, 0x1008c00)).toBe(true);
    expect(compareChipId(3, 0x1020, 0x103f)).toBe(true); // same ID, other revision
    expect(compareChipId(3, 0x1020, 0x1040)).toBe(false);
    expect(compareChipId(4, 0x1020, 0x1020)).toBe(false); // PIC: not used for memories
    expect(compareChipId(0, 0, 0)).toBe(false); // the programmer did not say what it read
  });
});

const spi = testChips.get("Acme/FLASH1")!; // a chip with an ID in the test database
const withId = { ...spi, chipId: 0xef4016 };

describe("checkChipId", () => {
  it("sends BEGIN, STATUS, READID, END and accepts the matching chip", async () => {
    const sim = new SimulatorTransport();
    sim.insert(withId);
    const recorder = new Recorder(sim);
    const device = await T48Device.connect(recorder);
    expect(await checkChipId(device, withId)).toEqual({ ok: true, id: 0xef4016 });
    expect(recorder.commands()).toEqual([0x00, 0x03, 0x39, 0x05, 0x04]);
    expect(sim.powered).toBe(false);
  });

  it("names expected and found for a wrong chip, and always powers the chip down", async () => {
    const sim = new SimulatorTransport({ id: { value: 0x123456 } });
    const device = await T48Device.connect(sim);
    expect(await checkChipId(device, withId)).toEqual({
      ok: false,
      expected: 0xef4016,
      found: 0x123456,
      type: 1,
    });
    expect(sim.powered).toBe(false);
  });

  it("a chip can be inserted with another ID than its own (a wrong or damaged chip)", async () => {
    const sim = new SimulatorTransport();
    sim.insert(withId, 0x1234);
    const device = await T48Device.connect(sim);
    expect(await checkChipId(device, withId)).toMatchObject({ ok: false, found: 0x1234 });
  });

  it("an empty socket (the programmer reads zeros) does not match", async () => {
    const device = await T48Device.connect(new SimulatorTransport());
    expect(await checkChipId(device, withId)).toMatchObject({ ok: false, found: 0 });
  });

  it("the error says what was expected and what was found, and has its own failure code", () => {
    const error = new ChipIdMismatchError(0xef4016, 0x123456, 1);
    expect(error.message).toContain("0xEF4016");
    expect(error.message).toContain("0x123456");
    expect(describeFailure(error)).toMatchObject({ code: "CHIP_ID_MISMATCH" });
  });
});
