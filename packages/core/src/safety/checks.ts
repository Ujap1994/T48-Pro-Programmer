import type { ChipEntry } from "../chips/types";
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

/**
 * Checks everything that can be checked before the chip is powered. Contact and
 * orientation cannot be checked on the T48 yet and are reported as skipped.
 */
export async function preflight(device: T48Device, chip: ChipEntry): Promise<PreflightReport> {
  const verified = VERIFIED_FIRMWARE.includes(device.info.firmwareNumeric);
  const checks: PreflightCheck[] = [
    verified
      ? { id: "device", status: "pass", message: `T48, firmware ${device.info.firmware}.` }
      : {
          id: "device",
          status: "warn",
          message: `Firmware ${device.info.firmware} has not been verified with this app. It is used as is; the firmware is never changed.`,
        },
    chipSupport(chip),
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
    chip.chipId === 0
      ? { id: "chip-id", status: "skipped", message: "This chip has no ID to compare." }
      : { id: "chip-id", status: "skipped", message: "Chip ID comparison is not implemented yet." },
    {
      id: "ovc",
      status: "deferred",
      message: "Over-current is checked automatically right after the chip is powered up.",
    },
  ];
  return { ok: checks.every((c) => c.status !== "fail"), checks };
}

function chipSupport(chip: ChipEntry): PreflightCheck {
  switch (chip.support) {
    case "hardware-verified":
    case "trace-verified":
      return {
        id: "chip-support",
        status: "pass",
        message: `${chip.name} has been verified (${chip.support}).`,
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
