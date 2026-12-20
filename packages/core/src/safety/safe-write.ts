import { checkWriteSize } from "../chips/database";
import type { ChipEntry } from "../chips/types";
import type { T48Device } from "../t48/device";
import { InvalidDataError, VerifyError } from "../t48/errors";
import { readChip, verifyChip, writeChip, type JobEvents } from "../t48/ops-i2c";
import { saveBackup, type SavedBackup } from "./backup";
import { preflight, PreflightFailedError, type PreflightReport } from "./checks";

export type { JobPhase } from "../t48/ops-i2c";

export interface SafeWriteOptions extends JobEvents {
  /** Where the automatic backup of the chip's previous contents is stored. */
  backupDir: string;
  /**
   * Continue although a safety check failed. Cannot make an unsupported chip programmable and does not cover
   * the chip ID: that has its own switch, `ignoreChipId`.
   */
  force?: boolean;
  /** Do not compare the chip ID before writing (the reference tool's `-y`). The report shows a warning. */
  ignoreChipId?: boolean;
  now?: Date;
  /** Called as soon as the backup is on disk (also useful when a later step fails). */
  onBackup?(saved: SavedBackup): void;
}

export interface SafeWriteResult {
  backup: SavedBackup;
  report: PreflightReport;
  verified: true;
}

/**
 * The one way to write a chip: safety checks, size check, automatic backup of
 * the current contents, write, read-back verification.
 */
export async function safeWrite(
  device: T48Device,
  chip: ChipEntry,
  data: Uint8Array,
  options: SafeWriteOptions,
): Promise<SafeWriteResult> {
  options.onPhase?.("preflight");
  const report = await preflight(device, chip, {
    operation: "write",
    chipId: options.ignoreChipId ? "ignore" : "check",
  });
  const wrongChip = report.checks.some((c) => c.id === "chip-id" && c.status === "fail");
  if (!report.ok && (!options.force || wrongChip)) throw new PreflightFailedError(report);
  const fit = checkWriteSize(chip, data.length);
  if (!fit.ok) throw new InvalidDataError(fit.reason);

  // The pre-flight has compared the chip ID (or the user switched it off): the reads and the write do not repeat it.
  const steps = { ...options, chipId: "ignore" as const };
  options.onPhase?.("backup");
  const original = await readChip(device, chip, steps);
  const backup = await saveBackup(options.backupDir, chip, original, options.now ?? new Date());
  options.onBackup?.(backup);

  options.onPhase?.("write");
  await writeChip(device, chip, data, steps);

  options.onPhase?.("verify");
  const result = await verifyChip(device, chip, data, steps);
  if (!result.ok) throw new VerifyError(result.firstMismatch, result.expected, result.actual);
  return { backup, report, verified: true };
}
