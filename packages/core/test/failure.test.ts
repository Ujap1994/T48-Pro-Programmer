import { describe, expect, it } from "vitest";
import { describeFailure } from "../src/failure";
import { PreflightFailedError } from "../src/safety/checks";
import {
  DeviceLostError,
  InvalidDataError,
  JobAbortedError,
  OvercurrentError,
  UnsupportedChipError,
  VerifyError,
} from "../src/t48/errors";
import {
  DeviceAccessError,
  DeviceBusyError,
  DeviceNotFoundError,
  TransportError,
} from "../src/transport/transport";

describe("describeFailure", () => {
  it.each([
    [new DeviceNotFoundError("a"), "DEVICE_NOT_FOUND"],
    [new DeviceBusyError("a"), "DEVICE_BUSY"],
    [new DeviceAccessError("a"), "DEVICE_ACCESS"],
    [new DeviceLostError("a"), "DEVICE_LOST"],
    [new TransportError("a"), "TRANSPORT"],
    [new InvalidDataError("a"), "INVALID_DATA"],
    [new UnsupportedChipError("a"), "UNSUPPORTED_CHIP"],
    [new OvercurrentError("a"), "OVERCURRENT"],
    [new JobAbortedError("a"), "ABORTED"],
    [new VerifyError(0x40, 1, 2), "VERIFY_FAILED"],
    [new Error("boom"), "ERROR"],
    ["text", "ERROR"],
  ])("maps %s to %s", (error, code) => {
    expect(describeFailure(error).code).toBe(code);
  });

  it("keeps the message and carries the preflight report and the verify address", () => {
    const report = {
      ok: false,
      checks: [{ id: "chip-support" as const, status: "fail" as const, message: "no" }],
    };
    expect(describeFailure(new PreflightFailedError(report))).toMatchObject({
      code: "PREFLIGHT_FAILED",
      extra: { preflight: report },
    });
    expect(describeFailure(new VerifyError(0x40, 1, 2)).extra).toEqual({ address: 0x40 });
    expect(describeFailure(new DeviceBusyError("in use")).message).toBe("in use");
  });
});
