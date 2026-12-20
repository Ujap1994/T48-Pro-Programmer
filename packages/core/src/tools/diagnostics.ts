/** Pure judgements about the diagnostics readings (no device access, usable from the renderer). */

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
