import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { PreflightFailedError } from "../../src/safety/checks";
import { safeWrite, type JobPhase } from "../../src/safety/safe-write";
import { T48Device } from "../../src/t48/device";
import { InvalidDataError, UnsupportedChipError, VerifyError } from "../../src/t48/errors";
import { ReplayTransport } from "../../src/transport/replay";
import { parseTrace, type TraceEntry } from "../../src/transport/trace";
import { Recorder } from "../helpers/recorder";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const readTrace = parseTrace(
  readFileSync(here("../fixtures/read-24lc64.trace.jsonl"), "utf8"),
).entries;
const writeTrace = parseTrace(
  readFileSync(here("../fixtures/write-24lc64.trace.jsonl"), "utf8"),
).entries;
const db = createChipDatabase(readChipsFile(here("../../../../data/chips.json")));
const lc64 = db.get("MICROCHIP memory/24LC64")!;
const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);
const CMD = { END: 0x04 };

const indexes = (entries: TraceEntry[], cmd: string) =>
  entries.flatMap((e, i) => (e.dir === "out" && e.ep === 1 && e.hex.startsWith(cmd) ? [i] : []));

/** version + backup read (blank chip) + the real write transaction + verify read (returns the marker). */
function fullTrace(): TraceEntry[] {
  const begins = indexes(writeTrace, "03");
  const ends = indexes(writeTrace, "04");
  return [
    ...readTrace.slice(0, 2),
    ...readTrace.slice(2),
    ...writeTrace.slice(begins[1]!, ends[1]! + 1),
    ...writeTrace.slice(begins[2]!, ends[2]! + 1),
  ].map((e, i) => ({ ...e, i }));
}

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

async function setup(edit?: (entries: TraceEntry[]) => void) {
  dir = await mkdtemp(join(tmpdir(), "t48-safe-"));
  const entries = fullTrace();
  edit?.(entries);
  const replay = new ReplayTransport(entries);
  const recorder = new Recorder(replay);
  return { device: await T48Device.connect(recorder), recorder, replay, dir };
}

describe("safeWrite", () => {
  it("backs up first, then writes, then verifies, and returns the backup", async () => {
    const { device, replay, dir } = await setup();
    const phases: JobPhase[] = [];
    let backupExistedBeforeWrite = false;
    const result = await safeWrite(device, lc64, marker, {
      backupDir: dir,
      now: new Date(2026, 11, 19, 14, 5, 9),
      onPhase: (phase) => {
        phases.push(phase);
        if (phase === "write")
          backupExistedBeforeWrite = existsSync(join(dir, "24LC64_20261219-140509.bin"));
      },
    });
    expect(phases).toEqual(["preflight", "backup", "write", "verify"]);
    expect(backupExistedBeforeWrite).toBe(true);
    expect(result.backup.fileName).toBe("24LC64_20261219-140509.bin");
    expect((await readFile(result.backup.path)).every((b) => b === 0xff)).toBe(true);
    expect(result.verified).toBe(true);
    expect(replay.isFinished()).toBe(true);
  });

  it("refuses data of the wrong size before touching the chip or writing a backup", async () => {
    const { device, recorder, dir } = await setup();
    await expect(
      safeWrite(device, lc64, new Uint8Array(100), { backupDir: dir }),
    ).rejects.toBeInstanceOf(InvalidDataError);
    expect(recorder.commands()).toEqual([0x00]);
    expect(await readdir(dir)).toEqual([]);
  });

  it("stops on a failed safety check; force cannot make an unsupported chip programmable", async () => {
    const { device, recorder, dir } = await setup();
    const listed = db.chips.find((c) => c.support === "listed" && c.codeSize > 0)!;
    const data = new Uint8Array(listed.codeSize);
    await expect(safeWrite(device, listed, data, { backupDir: dir })).rejects.toBeInstanceOf(
      PreflightFailedError,
    );
    await expect(
      safeWrite(device, listed, data, { backupDir: dir, force: true }),
    ).rejects.toBeInstanceOf(UnsupportedChipError);
    expect(recorder.commands()).toEqual([0x00]);
  });

  it("reports a failed read-back with the address, keeps the backup and powers down", async () => {
    const { device, recorder, dir } = await setup((entries) => {
      const lastTransaction = entries.slice(indexes(entries, "03").at(-1)!);
      const block = lastTransaction.find((e) => e.dir === "in" && e.ep === 0x82)!;
      const bytes = Buffer.from(block.hex, "hex");
      bytes[5] = (bytes[5] ?? 0) ^ 0xff;
      block.hex = bytes.toString("hex");
    });
    let backupPath = "";
    const error = await safeWrite(device, lc64, marker, {
      backupDir: dir,
      onBackup: (saved) => (backupPath = saved.path),
    }).catch((e) => e);
    expect(error).toBeInstanceOf(VerifyError);
    expect(error.address).toBe(5);
    expect(existsSync(backupPath)).toBe(true);
    expect(recorder.commands().at(-1)).toBe(CMD.END);
  });
});
