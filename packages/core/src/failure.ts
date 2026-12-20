import { SelfTestRefusedError } from "./diagnostics/selftest";
import { PreflightFailedError } from "./safety/checks";
import { ChipIdMismatchError } from "./t48/chip-id";
import {
  DeviceLostError,
  InvalidDataError,
  JobAbortedError,
  OvercurrentError,
  UnsupportedChipError,
  VerifyError,
} from "./t48/errors";
import {
  DeviceAccessError,
  DeviceBusyError,
  DeviceNotFoundError,
  TransportError,
} from "./transport/transport";

export interface Failure {
  /** Stable machine-readable code (used by the CLI's JSON output and the app). */
  code: string;
  message: string;
  extra?: Record<string, unknown>;
}

/** Turns any error into a stable code plus the message to show. */
export function describeFailure(error: unknown): Failure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof DeviceNotFoundError) return { code: "DEVICE_NOT_FOUND", message };
  if (error instanceof DeviceBusyError) return { code: "DEVICE_BUSY", message };
  if (error instanceof DeviceAccessError) return { code: "DEVICE_ACCESS", message };
  if (error instanceof DeviceLostError) return { code: "DEVICE_LOST", message };
  if (error instanceof TransportError) return { code: "TRANSPORT", message };
  if (error instanceof InvalidDataError) return { code: "INVALID_DATA", message };
  if (error instanceof UnsupportedChipError) return { code: "UNSUPPORTED_CHIP", message };
  if (error instanceof OvercurrentError) {
    // A self-test that stopped on over-current also carries what it had checked so far.
    const report = (error as { report?: unknown }).report;
    return { code: "OVERCURRENT", message, ...(report ? { extra: { report } } : {}) };
  }
  if (error instanceof ChipIdMismatchError) {
    return {
      code: "CHIP_ID_MISMATCH",
      message,
      extra: { expected: error.expected, found: error.found },
    };
  }
  if (error instanceof SelfTestRefusedError) return { code: "SELFTEST_REFUSED", message };
  if (error instanceof JobAbortedError) return { code: "ABORTED", message };
  if (error instanceof PreflightFailedError) {
    return { code: "PREFLIGHT_FAILED", message, extra: { preflight: error.report } };
  }
  if (error instanceof VerifyError) {
    return { code: "VERIFY_FAILED", message, extra: { address: error.address } };
  }
  return { code: "ERROR", message };
}
