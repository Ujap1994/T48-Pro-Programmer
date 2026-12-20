import type { T48Device } from "../t48/device";
import { ALL_PINS } from "../t48/diagnostics";

export type UsbLevel = "ok" | "low" | "bad" | "high";

/**
 * Judges the USB supply voltage that the programmer measures. USB allows 4.75 to 5.25 V; a lower voltage
 * (weak port, passive hub, long cable) is a common cause of failed writes. Only this rail is judged: the other
 * rails are internal supplies whose idle readings vary.
 */
export function assessUsbVoltage(volts: number): UsbLevel {
  if (!Number.isFinite(volts)) return "bad";
  if (volts > 5.25) return "high";
  if (volts >= 4.75) return "ok";
  if (volts >= 4.5) return "low";
  return "bad";
}

/** What a pin did when it was pulled down and when it was pulled up. */
export type PinClass = "follows" | "held-low" | "held-high" | "unstable";

export function classifyPin(down: boolean, up: boolean): PinClass {
  if (!down && up) return "follows";
  if (!down && !up) return "held-low";
  if (down && up) return "held-high";
  return "unstable";
}

/**
 * Samples every pin with a pull-down and with a pull-up (resistors only, nothing is driven) and classifies it.
 * A pin that does not follow the pulls is held by something: a short, a bridge, or a driven circuit. This is not a
 * contact test and says nothing about whether a chip sits correctly. The pin drivers are released afterwards.
 */
export async function scanPins(
  device: T48Device,
): Promise<{ classes: PinClass[]; overcurrent: boolean }> {
  try {
    await device.setPulls("down");
    const down = await device.readPins();
    await device.setPulls("up");
    const up = await device.readPins();
    return {
      classes: Array.from({ length: ALL_PINS }, (_, i) =>
        classifyPin(down.levels[i] ?? false, up.levels[i] ?? false),
      ),
      overcurrent: down.overcurrent || up.overcurrent,
    };
  } finally {
    await device.resetPinDrivers().catch(() => undefined);
  }
}
