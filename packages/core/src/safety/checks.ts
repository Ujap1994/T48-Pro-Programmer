import type { ChipEntry } from "../chips/types";
import { hasChipId } from "../chips/flags";
import { checkChipId } from "../t48/chip-id";
import type { T48Device } from "../t48/device";
import { T48Error } from "../t48/errors";

/** Firmware versions this app has been verified with on a real device. */
export const VERIFIED_FIRMWARE: readonly number[] = [0x123];

export type CheckId = "device" | "chip-support" | "contacts" | "orientation" | "chip-id" | "ovc";

/**
 * - `pass`: checked and fine
 * - `warn`: allowed, but the user should know
 * - `fail`: blocks the operation (unless forced and technically possible)
 * - `skipped`: no check is available; this is NEVER shown as a pass
 * - `deferred`: checked later, automatically (over-current exists only after power-up)
 */
export type CheckStatus = "pass" | "warn" | "fail" | "skipped" | "deferred";

export interface PreflightCheck {
  id: CheckId;
  status: CheckStatus;
  message: string;
}

export interface PreflightReport {
  /** True when no check failed. */
  ok: boolean;
  checks: PreflightCheck[];
}

export class PreflightFailedError extends T48Error {
  constructor(public readonly report: PreflightReport) {
    super(
      "Safety checks failed: " +
        report.checks
          .filter((c) => c.status === "fail")
          .map((c) => `${c.id}: ${c.message}`)
          .join(" "),
    );
  }
}

export interface PreflightOptions {
  /** What the job is about to do. Default: write (the strictest). */
  operation?: "read" | "write";
  /** `"ignore"`: do not compare the chip ID (the reference tool's `-y`); this shows as a warning. */
  chipId?: "check" | "ignore";
}

/**
 * Checks what can be checked before the job. Contact and orientation cannot be checked on the T48 yet and are
 * reported as skipped. The chip ID is compared by powering the chip up for a moment (as the reference tool does),
 * but only for a chip the app can handle and that has an ID.
 */
export async function preflight(
  device: T48Device,
  chip: ChipEntry,
  options: PreflightOptions = {},
): Promise<PreflightReport> {
  const operation = options.operation ?? "write";
  const verified = VERIFIED_FIRMWARE.includes(device.info.firmwareNumeric);
  const support = chipSupport(chip, operation);
  const checks: PreflightCheck[] = [
    verified
      ? { id: "device", status: "pass", message: `T48, firmware ${device.info.firmware}.` }
      : {
          id: "device",
          status: "warn",
          message: `Firmware ${device.info.firmware} has not been verified with this app. It is used as is; the firmware is never changed.`,
        },
    support,
    {
      id: "contacts",
      status: "skipped",
      message:
        "No contact check is available for the T48 yet. Check the insertion graphic carefully.",
    },
    {
      id: "orientation",
      status: "skipped",
      message:
        "No orientation check is available for the T48 yet. Pin 1 must be at the marked end of the socket.",
    },
    await chipIdCheck(device, chip, support.status !== "fail", options.chipId),
    {
      id: "ovc",
      status: "deferred",
      message: "Over-current is checked automatically right after the chip is powered up.",
    },
  ];
  return { ok: checks.every((c) => c.status !== "fail"), checks };
}

const hex = (n: number): string => `0x${n.toString(16).toUpperCase().padStart(4, "0")}`;

async function chipIdCheck(
  device: T48Device,
  chip: ChipEntry,
  handled: boolean,
  mode: "check" | "ignore" | undefined,
): Promise<PreflightCheck> {
  if (!hasChipId(chip)) {
    return { id: "chip-id", status: "skipped", message: "This chip has no ID to compare." };
  }
  if (!handled) {
    return {
      id: "chip-id",
      status: "skipped",
      message: "Not checked: the chip is not supported for this job, so it is not powered.",
    };
  }
  if (mode === "ignore") {
    return {
      id: "chip-id",
      status: "warn",
      message: "The chip ID comparison was switched off. Make sure the right chip is inserted.",
    };
  }
  const result = await checkChipId(device, chip);
  return result.ok
    ? { id: "chip-id", status: "pass", message: `Chip ID ${hex(result.id)} matches ${chip.name}.` }
    : {
        id: "chip-id",
        status: "fail",
        message: `Wrong chip: expected the ID ${hex(result.expected)}, found ${hex(result.found)}. Check that the right chip is inserted, the right way round.`,
      };
}

function chipSupport(chip: ChipEntry, operation: "read" | "write"): PreflightCheck {
  if (operation === "write" && chip.canRead && !chip.canWrite) {
    return {
      id: "chip-support",
      status: "fail",
      message: `${chip.name} can be read but not written yet: only I2C EEPROMs (24Cxx) can be written in this version.`,
    };
  }
  switch (chip.support) {
    case "hardware-verified":
      return {
        id: "chip-support",
        status: "pass",
        message: `${chip.name} has been verified (${chip.support}).`,
      };
    case "trace-verified":
      return {
        id: "chip-support",
        status: "warn",
        message: `${chip.name} is trace-verified: its read request sequence equals the reference tool's, but it has not been tested on real hardware with this app yet. Reading does not change the chip.`,
      };
    case "experimental":
      return {
        id: "chip-support",
        status: "warn",
        message: `${chip.name} is experimental: not tested on real hardware yet. Use a spare chip and keep a backup.`,
      };
    default:
      return {
        id: "chip-support",
        status: "fail",
        message: `${chip.name} is listed but not supported yet.`,
      };
  }
}
