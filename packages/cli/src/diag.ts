import {
  T48Device,
  assessUsbVoltage,
  classifyPin,
  runSelfTest,
  scanPins,
  type PinClass,
  type Rails,
  type SelfTestReport,
} from "@t48/core";
import { UsageError } from "./common";

export type Pulls = "none" | "up" | "down";

export function parsePulls(value: string | undefined): Pulls {
  if (value === undefined) return "none";
  if (value === "none" || value === "up" || value === "down") return value;
  throw new UsageError(`Unknown --pulls "${value}". Use none, up or down.`);
}

export interface DiagReading {
  device: { firmware: string; usbSpeedMbps: number | null };
  rails: Rails;
  usb: { level: ReturnType<typeof assessUsbVoltage> };
  overcurrent: boolean;
  pulls: Pulls;
  /** Level of every pin (index 0 = pin 1). */
  pins: boolean[];
  scan?: { stuck: { pin: number; class: PinClass }[]; overcurrent: boolean };
}

/** The pins that do not follow the pulls; pins 52, 54 and 56 have no I/O line and are skipped. */
const NO_IO = new Set([52, 54, 56]);

/**
 * Reads the supply rails and the pin levels. Passive: with `--pulls` only resistors are switched, nothing is
 * driven. The pin drivers are released afterwards.
 */
export async function readDiagnostics(
  device: T48Device,
  options: { pulls: Pulls; scan: boolean },
): Promise<DiagReading> {
  const rails = await device.measureRails();
  let pins: boolean[];
  let overcurrent: boolean;
  let scan: DiagReading["scan"];
  if (options.scan) {
    const result = await scanPins(device);
    scan = {
      stuck: result.classes.flatMap((c, i) =>
        c !== "follows" && !NO_IO.has(i + 1) ? [{ pin: i + 1, class: c }] : [],
      ),
      overcurrent: result.overcurrent,
    };
    const sample = await device.readPins();
    pins = sample.levels;
    overcurrent = result.overcurrent || sample.overcurrent;
  } else {
    try {
      if (options.pulls !== "none") await device.setPulls(options.pulls);
      const sample = await device.readPins();
      pins = sample.levels;
      overcurrent = sample.overcurrent;
    } finally {
      if (options.pulls !== "none") await device.resetPinDrivers().catch(() => undefined);
    }
  }
  return {
    device: { firmware: device.info.firmware, usbSpeedMbps: device.info.usbSpeedMbps },
    rails,
    usb: { level: assessUsbVoltage(rails.usb) },
    overcurrent,
    pulls: options.scan ? "none" : options.pulls,
    pins,
    ...(scan ? { scan } : {}),
  };
}

export async function runCliSelfTest(
  device: T48Device,
  socketEmpty: boolean,
  signal: AbortSignal | undefined,
): Promise<SelfTestReport> {
  return runSelfTest(device, { socketEmpty, signal });
}

export { classifyPin };
