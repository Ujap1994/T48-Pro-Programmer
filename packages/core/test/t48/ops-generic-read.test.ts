import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { SimulatorTransport } from "../../src/simulator/simulator";
import { ChipIdMismatchError } from "../../src/t48/chip-id";
import { T48Device } from "../../src/t48/device";
import { UnsupportedChipError } from "../../src/t48/errors";
import { readChip, verifyChip, writeChip } from "../../src/t48/ops-i2c";
import { Recorder } from "../helpers/recorder";

const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../../data/chips.json", import.meta.url))),
);
const CMD = { VERSION: 0x00, BEGIN: 0x03, END: 0x04, ID: 0x05, READ: 0x0d, STATUS: 0x39 };

// A parallel flash with an ID (proto 8) and a small SPI EEPROM without one (proto 3): both read-only (trace-verified).
const withId = db.chips.find((c) => c.name === "SST37VF512")!;
const noId = db.chips.find((c) => c.name === "AT25010")!;
const contents = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff);

const connect = async (chip: typeof withId, id = chip.chipId) => {
  const sim = new SimulatorTransport({ contents: contents(chip.codeSize), id: { value: id } });
  const recorder = new Recorder(sim);
  return { device: await T48Device.connect(recorder), recorder, sim };
};

describe("reading a trace-verified chip (read-only family)", () => {
  it("both chips are trace-verified and read-only", () => {
    for (const c of [withId, noId]) {
      expect(c).toMatchObject({ support: "trace-verified", canRead: true, canWrite: false });
    }
    expect(withId.chipId).toBe(0xbfc4);
    expect(noId.chipId).toBe(0);
  });

  it("checks the chip ID first, exactly as the reference tool: BEGIN STATUS READID END, then the read", async () => {
    const { device, recorder } = await connect(withId);
    const data = await readChip(device, withId);
    expect(data).toEqual(contents(withId.codeSize));
    const commands = recorder.commands();
    expect(commands.slice(0, 7)).toEqual([
      CMD.VERSION,
      CMD.BEGIN,
      CMD.STATUS,
      CMD.ID,
      CMD.END,
      CMD.BEGIN,
      CMD.STATUS,
    ]);
    expect(commands.slice(7, 9)).toEqual([CMD.READ, CMD.STATUS]);
    expect(commands.at(-1)).toBe(CMD.END);
    expect(commands.filter((c) => c === CMD.ID)).toHaveLength(1);
    expect(commands.filter((c) => c === CMD.READ)).toHaveLength(
      withId.codeSize / withId.readBuffer,
    );
  });

  it("a chip without an ID is read with no ID query at all", async () => {
    const { device, recorder } = await connect(noId);
    await readChip(device, noId);
    expect(recorder.commands()).not.toContain(CMD.ID);
    expect(recorder.commands().slice(0, 4)).toEqual([CMD.VERSION, CMD.BEGIN, CMD.STATUS, CMD.READ]);
  });

  it("refuses the wrong chip before anything is read, and powers the chip down", async () => {
    const { device, recorder, sim } = await connect(withId, 0x1234);
    await expect(readChip(device, withId)).rejects.toBeInstanceOf(ChipIdMismatchError);
    expect(recorder.commands()).not.toContain(CMD.READ);
    expect(sim.powered).toBe(false);
  });

  it("reads anyway when told to ignore the ID (the reference tool's -y)", async () => {
    const { device, recorder } = await connect(withId, 0x1234);
    const data = await readChip(device, withId, { chipId: "ignore" });
    expect(data).toHaveLength(withId.codeSize);
    expect(recorder.commands()).not.toContain(CMD.ID);
  });

  it("verifyChip checks the ID too", async () => {
    const { device } = await connect(withId, 0x1234);
    await expect(verifyChip(device, withId, contents(withId.codeSize))).rejects.toBeInstanceOf(
      ChipIdMismatchError,
    );
  });

  it("an empty socket (ID reads as zeros) is refused as well", async () => {
    const { device } = await connect(withId, 0);
    await expect(readChip(device, withId)).rejects.toBeInstanceOf(ChipIdMismatchError);
  });

  it("writing is refused for a read-only chip, before the programmer is touched", async () => {
    const { device, recorder } = await connect(noId);
    await expect(writeChip(device, noId, contents(noId.codeSize))).rejects.toThrow(
      /can be read, but not written/,
    );
    await expect(writeChip(device, noId, contents(noId.codeSize))).rejects.toBeInstanceOf(
      UnsupportedChipError,
    );
    expect(recorder.commands()).toEqual([CMD.VERSION]);
  });

  it("reading is refused for a chip that is only listed", async () => {
    const mcu = db.chips.find((c) => c.type === "mcu")!;
    const { device, recorder } = await connect(withId);
    await expect(readChip(device, mcu)).rejects.toBeInstanceOf(UnsupportedChipError);
    expect(recorder.commands()).toEqual([CMD.VERSION]);
  });
});

describe("addresses of the read blocks (as the reference tool sends them)", () => {
  const word = db.chips.find((c) => c.name === "M5M27C102K@DIP40")!; // 16-bit EPROM: word addresses
  const blockAddresses = (recorder: Recorder) =>
    recorder.writes
      .filter((w) => w.endpoint === 0x01 && w.data[0] === CMD.READ)
      .map((w) => new DataView(w.data.buffer, w.data.byteOffset).getUint32(4, true));

  it("a word-organised chip is addressed in words: the byte address halved", async () => {
    expect(word).toMatchObject({ support: "trace-verified" });
    const sim = new SimulatorTransport({ id: { value: word.chipId } });
    const recorder = new Recorder(sim);
    await readChip(await T48Device.connect(recorder), word, { chipId: "ignore" });
    const addresses = blockAddresses(recorder);
    expect(addresses.slice(0, 3)).toEqual([0, word.readBuffer / 2, word.readBuffer]);
    expect(addresses).toHaveLength(word.codeSize / word.readBuffer);
  });

  it("a byte-organised chip is addressed in bytes", async () => {
    const recorder = new Recorder(new SimulatorTransport({ id: { value: withId.chipId } }));
    await readChip(await T48Device.connect(recorder), withId);
    expect(blockAddresses(recorder).slice(0, 3)).toEqual([
      0,
      withId.readBuffer,
      2 * withId.readBuffer,
    ]);
  });
});
