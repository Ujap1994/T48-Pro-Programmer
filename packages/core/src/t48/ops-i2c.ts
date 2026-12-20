import { checkWriteSize } from "../chips/database";
import { dataOffset, hasChipId, isWordOrganised } from "../chips/flags";
import type { ChipEntry } from "../chips/types";
import type { T48Device } from "./device";
import { ChipIdMismatchError, checkChipId } from "./chip-id";
import { InvalidDataError, JobAbortedError, UnsupportedChipError, VerifyError } from "./errors";

export type JobPhase = "preflight" | "backup" | "write" | "verify";

export interface JobEvents {
  /** Progress of the current step; it restarts for every phase. */
  onProgress?(done: number, total: number): void;
  onPhase?(phase: JobPhase): void;
  signal?: AbortSignal;
  /**
   * `"ignore"` does not compare the chip ID before reading (the reference tool's `-y`; also used by the write flow,
   * which has checked the ID in its pre-flight already). Default: compare, for chips that have an ID.
   */
  chipId?: "check" | "ignore";
}

export type VerifyResult =
  { ok: true } | { ok: false; firstMismatch: number; expected?: number; actual?: number };

/** What the chip may be used for, from its capabilities (see `chips/database.ts`). */
function assertCan(chip: ChipEntry, operation: "read" | "write"): void {
  if (operation === "read" ? !chip.canRead : !chip.canWrite) {
    throw new UnsupportedChipError(
      operation === "write" && chip.canRead
        ? `${chip.name} can be read, but not written yet: only I2C EEPROMs (24Cxx) can be written in this version.`
        : `${chip.name} is not supported yet: this version reads memories whose read sequence is verified and writes I2C EEPROMs (24Cxx).`,
    );
  }
  if (
    chip.readBuffer <= 0 ||
    (operation === "write" && chip.writeBuffer <= 0) ||
    chip.codeSize <= 0
  ) {
    throw new UnsupportedChipError(`${chip.name} has an incomplete database entry.`);
  }
}

/** The address the programmer is given for a byte position: 16-bit chips are addressed in words. */
function deviceAddress(chip: ChipEntry, byteAddress: number): number {
  const address = byteAddress + dataOffset(chip);
  return isWordOrganised(chip) ? Math.floor(address / 2) : address;
}

/** Compares the chip ID (for a chip that has one) unless the job says to ignore it. */
async function requireChipId(device: T48Device, chip: ChipEntry, events: JobEvents): Promise<void> {
  if (!hasChipId(chip) || events.chipId === "ignore") return;
  const check = await checkChipId(device, chip);
  if (!check.ok) throw new ChipIdMismatchError(check.expected, check.found, check.type);
}

/** Runs `work` between power-up and power-down; power-down is always attempted. */
async function inTransaction<T>(
  device: T48Device,
  chip: ChipEntry,
  work: () => Promise<T>,
): Promise<T> {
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
  assertCan(chip, "read");
  await requireChipId(device, chip, events);
  return inTransaction(device, chip, async () => {
    const total = chip.codeSize;
    const data = new Uint8Array(total);
    events.onProgress?.(0, total);
    for (let address = 0; address < total; address += chip.readBuffer) {
      checkAbort(events);
      const length = Math.min(chip.readBuffer, total - address);
      data.set(await device.readBlock(deviceAddress(chip, address), length), address);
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
  assertCan(chip, "write");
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
