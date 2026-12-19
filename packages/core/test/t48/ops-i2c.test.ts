import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { T48Device } from "../../src/t48/device";
import {
  DeviceLostError,
  InvalidDataError,
  JobAbortedError,
  OvercurrentError,
  UnsupportedChipError,
  VerifyError,
} from "../../src/t48/errors";
import { readChip, verifyChip, writeChip } from "../../src/t48/ops-i2c";
import { ReplayTransport } from "../../src/transport/replay";
import { TransportTimeoutError } from "../../src/transport/transport";
import { parseTrace, type TraceEntry } from "../../src/transport/trace";
import { Recorder } from "../helpers/recorder";

const fixture = parseTrace(
  readFileSync(
    fileURLToPath(new URL("../fixtures/read-24lc64.trace.jsonl", import.meta.url)),
    "utf8",
  ),
);
const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../../data/chips.json", import.meta.url))),
);
const lc64 = db.get("MICROCHIP memory/24LC64")!;

/** Replays the recorded read; `edit` may alter entries (e.g. to inject over-current). */
async function setup(edit?: (entries: TraceEntry[]) => void) {
  const entries = fixture.entries.map((e) => ({ ...e }));
  edit?.(entries);
  const replay = new ReplayTransport(entries);
  const recorder = new Recorder(replay);
  const device = await T48Device.connect(recorder);
  return { device, recorder, replay };
}

const CMD = { BEGIN: 0x03, END: 0x04, READ: 0x0d, STATUS: 0x39 };

describe("readChip (24LC64, replayed from the real device)", () => {
  it("sends exactly the recorded traffic and returns the chip contents", async () => {
    const { device, replay } = await setup();
    const data = await readChip(device, lc64);
    expect(data).toHaveLength(8192);
    expect(data.every((b) => b === 0xff)).toBe(true);
    expect(replay.isFinished()).toBe(true);
  });

  it("begins the transaction before any read and polls the status right after power-up", async () => {
    const { device, recorder } = await setup();
    await readChip(device, lc64);
    const commands = recorder.commands();
    expect(commands.slice(0, 5)).toEqual([0x00, CMD.BEGIN, CMD.STATUS, CMD.READ, CMD.STATUS]);
    expect(commands.at(-1)).toBe(CMD.END);
  });

  it("reports monotonic progress up to the chip size", async () => {
    const { device } = await setup();
    const seen: [number, number][] = [];
    await readChip(device, lc64, { onProgress: (done, total) => seen.push([done, total]) });
    expect(seen[0]).toEqual([0, 8192]);
    expect(seen.at(-1)).toEqual([8192, 8192]);
    expect(seen.every(([d], i) => i === 0 || d > seen[i - 1]![0])).toBe(true);
  });

  it("stops with OvercurrentError right after power-up and never reads", async () => {
    const { device, recorder } = await setup((entries) => {
      const status = Buffer.from(entries[4]!.hex, "hex");
      status[12] = 1;
      entries[4]!.hex = status.toString("hex");
    });
    await expect(readChip(device, lc64)).rejects.toBeInstanceOf(OvercurrentError);
    expect(recorder.commands()).not.toContain(CMD.READ);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });

  it("stops with OvercurrentError when it appears during the job and powers down", async () => {
    const { device, recorder } = await setup((entries) => {
      const status = Buffer.from(entries[8]!.hex, "hex");
      status[12] = 1;
      entries[8]!.hex = status.toString("hex");
    });
    await expect(readChip(device, lc64)).rejects.toBeInstanceOf(OvercurrentError);
    expect(recorder.commands().filter((c) => c === CMD.READ)).toHaveLength(1);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });

  it("reports DeviceLostError when the programmer disappears mid-read and still tries to power down", async () => {
    const { device, recorder } = await setup();
    recorder.failAfter(12, new Error("USB transfer failed: device gone"));
    await expect(readChip(device, lc64)).rejects.toBeInstanceOf(DeviceLostError);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });

  it("treats a transfer timeout as a lost device", async () => {
    const { device, recorder } = await setup();
    recorder.failAfter(8, new TransportTimeoutError("no answer"));
    await expect(readChip(device, lc64)).rejects.toBeInstanceOf(DeviceLostError);
  });

  it("cancels cleanly: JobAbortedError, no further reads, transaction ended", async () => {
    const { device, recorder } = await setup();
    const abort = new AbortController();
    const job = readChip(device, lc64, {
      signal: abort.signal,
      onProgress: (done) => {
        if (done >= 3 * 128) abort.abort();
      },
    });
    await expect(job).rejects.toBeInstanceOf(JobAbortedError);
    expect(recorder.commands().filter((c) => c === CMD.READ)).toHaveLength(3);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });

  it("refuses chips outside the I2C EEPROM family without sending anything", async () => {
    const { device, recorder } = await setup();
    const spiFlash = db.chips.find((c) => c.protocolId === 0x03 && c.type === "memory")!;
    await expect(readChip(device, spiFlash)).rejects.toBeInstanceOf(UnsupportedChipError);
    expect(recorder.commands()).toEqual([0x00]);
  });
});

describe("verifyChip", () => {
  it("accepts identical data", async () => {
    const { device } = await setup();
    expect(await verifyChip(device, lc64, new Uint8Array(8192).fill(0xff))).toEqual({ ok: true });
  });

  it("reports the first differing address", async () => {
    const { device } = await setup();
    const wrong = new Uint8Array(8192).fill(0xff);
    wrong[300] = 0x12;
    wrong[5000] = 0x34;
    expect(await verifyChip(device, lc64, wrong)).toEqual({
      ok: false,
      firstMismatch: 300,
      expected: 0x12,
      actual: 0xff,
    });
  });

  it("treats a file of the wrong size as a mismatch at its end", async () => {
    const { device } = await setup();
    const result = await verifyChip(device, lc64, new Uint8Array(100).fill(0xff));
    expect(result).toEqual({ ok: false, firstMismatch: 100, actual: 0xff });
  });
});

// ---- write path, pinned to a REAL minipro write of a marker pattern (blank test chip) ----
const writeFixture = parseTrace(
  readFileSync(
    fileURLToPath(new URL("../fixtures/write-24lc64.trace.jsonl", import.meta.url)),
    "utf8",
  ),
);
const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);

/** Version exchange + the real write transaction (minipro's check transaction and verify read are skipped). */
function writeEntries(): TraceEntry[] {
  const all = writeFixture.entries.map((e) => ({ ...e }));
  const ends = all.flatMap((e, i) =>
    e.dir === "out" && e.ep === 1 && e.hex.startsWith("04") ? [i] : [],
  );
  return [...all.slice(0, 2), ...all.slice(6, ends[1]! + 1)];
}

async function setupWrite(edit?: (entries: TraceEntry[]) => void) {
  const entries = writeEntries();
  edit?.(entries);
  const replay = new ReplayTransport(entries);
  const recorder = new Recorder(replay);
  return { device: await T48Device.connect(recorder), recorder, replay, entries };
}

const WRITE = 0x0c;

describe("writeChip (24LC64, replayed from a real minipro write)", () => {
  it("sends exactly the recorded traffic: 256 blocks of 32 bytes, each followed by a status poll", async () => {
    const { device, replay, recorder } = await setupWrite();
    await writeChip(device, lc64, marker);
    expect(replay.isFinished()).toBe(true);
    const commands = recorder.commands();
    expect(commands.filter((c) => c === WRITE)).toHaveLength(256);
    expect(commands.slice(0, 5)).toEqual([0x00, CMD.BEGIN, CMD.STATUS, WRITE, CMD.STATUS]);
    expect(commands.at(-1)).toBe(CMD.END);
  });

  it("reports progress up to the chip size", async () => {
    const { device } = await setupWrite();
    const seen: number[] = [];
    await writeChip(device, lc64, marker, { onProgress: (done) => seen.push(done) });
    expect(seen[0]).toBe(0);
    expect(seen.at(-1)).toBe(8192);
  });

  it.each([0, 8191, 8193])("refuses %i bytes before touching the chip", async (bytes) => {
    const { device, recorder } = await setupWrite();
    await expect(writeChip(device, lc64, new Uint8Array(bytes))).rejects.toBeInstanceOf(
      InvalidDataError,
    );
    expect(recorder.commands()).toEqual([0x00]);
  });

  it("raises VerifyError with the address when the programmer's verify-while-writing fails", async () => {
    const { device, recorder } = await setupWrite((entries) => {
      const statusReplies = entries.filter(
        (e) => e.dir === "in" && e.ep === 0x81 && e.hex.length === 64,
      );
      const bad = Buffer.from(statusReplies[4]!.hex, "hex"); // after the 3rd written block
      bad[0] = 1;
      bad[2] = 0x12;
      bad[4] = 0x34;
      bad[8] = 0x40;
      statusReplies[4]!.hex = bad.toString("hex");
    });
    const error = await writeChip(device, lc64, marker).catch((e) => e);
    expect(error).toBeInstanceOf(VerifyError);
    expect(error.address).toBe(0x40);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });

  it("stops with OvercurrentError while writing and powers down", async () => {
    const { device, recorder } = await setupWrite((entries) => {
      const statusReplies = entries.filter(
        (e) => e.dir === "in" && e.ep === 0x81 && e.hex.length === 64,
      );
      const bad = Buffer.from(statusReplies[2]!.hex, "hex");
      bad[12] = 1;
      statusReplies[2]!.hex = bad.toString("hex");
    });
    await expect(writeChip(device, lc64, marker)).rejects.toBeInstanceOf(OvercurrentError);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });

  it("cancels between blocks without leaving the chip powered", async () => {
    const { device, recorder } = await setupWrite();
    const abort = new AbortController();
    const job = writeChip(device, lc64, marker, {
      signal: abort.signal,
      onProgress: (done) => {
        if (done >= 2 * 32) abort.abort();
      },
    });
    await expect(job).rejects.toBeInstanceOf(JobAbortedError);
    expect(recorder.commands().filter((c) => c === WRITE)).toHaveLength(2);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });

  it("reports DeviceLostError when the programmer disappears mid-write", async () => {
    const { device, recorder } = await setupWrite();
    recorder.failAfter(20, new Error("device gone"));
    await expect(writeChip(device, lc64, marker)).rejects.toBeInstanceOf(DeviceLostError);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });

  it("refuses chips outside the I2C EEPROM family without sending anything", async () => {
    const { device, recorder } = await setupWrite();
    const spiFlash = db.chips.find((c) => c.protocolId === 0x03 && c.type === "memory")!;
    await expect(
      writeChip(device, spiFlash, new Uint8Array(spiFlash.codeSize)),
    ).rejects.toBeInstanceOf(UnsupportedChipError);
    expect(recorder.commands()).toEqual([0x00]);
  });
});
