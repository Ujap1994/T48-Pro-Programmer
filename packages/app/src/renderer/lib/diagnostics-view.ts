import type { PinClass } from "@t48/core/tools";

/** ZIF socket pins plus the ICSP / J pins, as the programmer reports them. */
export const PIN_COUNT = 56;
export const ZIF_PIN_COUNT = 48;

export interface PinCell {
  pin: number;
  /** `right`: pins 1-24 (1 at the bottom), `left`: 25-48 (25 at the top), `extra`: the ICSP / J pins. */
  column: "right" | "left" | "extra";
  /** Zero at the top. */
  row: number;
}

/**
 * Where each pin is drawn: like the socket with the chip at its lower end and pin 1 at the bottom right,
 * the numbers running up the right column and down the left one.
 */
export function pinGridLayout(): PinCell[] {
  return Array.from({ length: PIN_COUNT }, (_, i) => {
    const pin = i + 1;
    if (pin <= 24) return { pin, column: "right" as const, row: 24 - pin };
    if (pin <= ZIF_PIN_COUNT) return { pin, column: "left" as const, row: pin - 25 };
    return { pin, column: "extra" as const, row: pin - 49 };
  });
}

/** Pins without an I/O line (the reference tool skips them too): their reading says nothing. */
export const isNoIo = (pin: number): boolean => pin === 52 || pin === 54 || pin === 56;

/** The pins that do not follow the pulls (pins without an I/O line are never listed). */
export function anomalies(
  classes: readonly PinClass[],
): { pin: number; class: Exclude<PinClass, "follows"> }[] {
  return classes.flatMap((c, i) =>
    c !== "follows" && !isNoIo(i + 1) ? [{ pin: i + 1, class: c }] : [],
  );
}

/**
 * What kind of problem a failed self-test check is, from its id: `vpp-31` (the pin did not show the expected
 * level), `gnd-4-short-12` (another pin showed the tested level) or `ocp-vpp` (the over-current protection).
 */
export function checkKind(check: { id: string; group: string }): "pin" | "short" | "ocp" {
  if (check.group.startsWith("ocp-")) return "ocp";
  return check.id.includes("-short-") ? "short" : "pin";
}
