import { checkWriteSize } from "../chips/database";
import type { ChipEntry } from "../chips/types";
import type { T48Device } from "./device";
import { InvalidDataError, JobAbortedError, UnsupportedChipError, VerifyError } from "./errors";

const PROTOCOL_I2C_24C = 0x01;

export type JobPhase = "preflight" | "backup" | "write" | "verify";

export interface JobEvents {
  /** Progress of the current step; it restarts for every phase. */
  onProgress?(done: number, total: number): void;
  onPhase?(phase: JobPhase): void;
  signal?: AbortSignal;
}

export type VerifyResult =
  { ok: true } | { ok: false; firstMismatch: number; expected?: number; actual?: number };

function assertSupported(chip: ChipEntry): void {
  if (chip.type !== "memory" || chip.protocolId !== PROTOCOL_I2C_24C) {
    throw new UnsupportedChipError(
      `${chip.name} is not supported yet: only I2C EEPROMs (24Cxx) can be programmed in this version.`,
    );
  }
  if (chip.readBuffer <= 0 || chip.writeBuffer <= 0 || chip.codeSize <= 0) {
    throw new UnsupportedChipError(`${chip.name} has an incomplete database entry.`);
  }
}

/** Runs `work` between power-up and power-down; power-down is always attempted. */
async function inTransaction<T>(
  device: T48Device,
  chip: ChipEntry,
  work: () => Promise<T>,
): Promise<T> {
  assertSupported(chip);
  try {
    await device.beginTransaction(chip);
    return await work();
  } finally {
    await device.endTransaction().catch(() => undefined);
  }
}

function checkAbort(events: JobEvents): void {
  if (events.signal?.aborted) throw new JobAbortedError("The job was cancelled.");
}

/** Reads the whole chip. */
export async function readChip(
  device: T48Device,
  chip: ChipEntry,
  events: JobEvents = {},
): Promise<Uint8Array> {
  return inTransaction(device, chip, async () => {
    const total = chip.codeSize;
    const data = new Uint8Array(total);
    events.onProgress?.(0, total);
    for (let address = 0; address < total; address += chip.readBuffer) {
      checkAbort(events);
      const length = Math.min(chip.readBuffer, total - address);
      data.set(await device.readBlock(address, length), address);
      await device.checkStatus();
      events.onProgress?.(address + length, total);
    }
    return data;
  });
}

/** Reads the chip and compares it with `expected`; a length difference is a mismatch at the shorter end. */
export async function verifyChip(
  device: T48Device,
  chip: ChipEntry,
  expected: Uint8Array,
  events: JobEvents = {},
): Promise<VerifyResult> {
  const actual = await readChip(device, chip, events);
  const length = Math.max(actual.length, expected.length);
  for (let i = 0; i < length; i++) {
    if (actual[i] !== expected[i]) {
      return { ok: false, firstMismatch: i, expected: expected[i], actual: actual[i] };
    }
  }
  return { ok: true };
}

/**
 * Writes the whole chip. The programmer verifies each block while writing and
 * reports a difference through the status poll (`VerifyError`). Call
 * `verifyChip` afterwards for a full read-back.
 */
export async function writeChip(
  device: T48Device,
  chip: ChipEntry,
  data: Uint8Array,
  events: JobEvents = {},
): Promise<void> {
  assertSupported(chip);
  const fit = checkWriteSize(chip, data.length);
  if (!fit.ok) throw new InvalidDataError(fit.reason);
  await inTransaction(device, chip, async () => {
    const total = chip.codeSize;
    events.onProgress?.(0, total);
    for (let address = 0; address < total; address += chip.writeBuffer) {
      checkAbort(events);
      const length = Math.min(chip.writeBuffer, total - address);
      await device.writeBlock(address, data.subarray(address, address + length), chip.writeBuffer);
      const status = await device.checkStatus();
      if (status.error !== 0) {
        // c2 is the value that should be there (file), c1 the value found on the chip.
        throw new VerifyError(status.address, status.c2 & 0xff, status.c1 & 0xff);
      }
      events.onProgress?.(address + length, total);
    }
  });
}
