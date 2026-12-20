import {
  ALL_PINS,
  DiagCmd,
  GND_PINS,
  VCC_PINS,
  VPP_PINS,
  type PinDriver,
} from "../t48/diagnostics";

export interface PinModelOptions {
  /** Pins (1-based) that are shorted to GND. */
  stuckLow?: number[];
  /** Pins (1-based) that are shorted to a supply. */
  stuckHigh?: number[];
  /** The over-current protection of this rail does not react. */
  protectionBroken?: "vpp" | "vcc";
}

const driversOf = (table: readonly PinDriver[], message: Uint8Array): Set<number> =>
  new Set(table.filter((p) => ((message[p.byte] ?? 0) & p.mask) !== 0).map((p) => p.pin));

/**
 * The pins of a simulated programmer with an empty socket: pulls, pin drivers, pin outputs, and optional
 * short circuits. A driver request replaces the previous set of that kind; a pull request releases the
 * outputs (as the reference self-test expects); reset clears everything.
 */
export class PinModel {
  private pull: "none" | "up" | "down" = "none";
  private vpp = new Set<number>();
  private vcc = new Set<number>();
  private gnd = new Set<number>();
  private outputs = new Map<number, boolean>();

  constructor(private readonly options: PinModelOptions = {}) {}

  /** True when nothing is driven and no pull is set (the start state). */
  get clean(): boolean {
    return (
      this.pull === "none" &&
      this.vpp.size + this.vcc.size + this.gnd.size === 0 &&
      this.outputs.size === 0
    );
  }

  /** Handles a diagnostics request; false when the command is not a pin command. */
  apply(message: Uint8Array): boolean {
    switch (message[0]) {
      case DiagCmd.RESET_PIN_DRIVERS:
        this.pull = "none";
        this.vpp.clear();
        this.vcc.clear();
        this.gnd.clear();
        this.outputs.clear();
        return true;
      case DiagCmd.SET_VCC_PIN:
        this.vcc = driversOf(VCC_PINS, message);
        return true;
      case DiagCmd.SET_VPP_PIN:
        this.vpp = driversOf(VPP_PINS, message);
        return true;
      case DiagCmd.SET_GND_PIN:
        this.gnd = driversOf(GND_PINS, message);
        return true;
      case DiagCmd.SET_PULLUPS:
      case DiagCmd.SET_PULLDOWNS:
        this.pull = message[0] === DiagCmd.SET_PULLUPS ? "up" : "down";
        this.outputs.clear();
        return true;
      case DiagCmd.SET_OUT:
        this.outputs.set((message[4] ?? 0) + 1, (message[1] ?? 0) !== 0);
        return true;
      default:
        return false;
    }
  }

  sample(): { levels: boolean[]; overcurrent: boolean } {
    let overcurrent = false;
    const levels: boolean[] = [];
    for (let pin = 1; pin <= ALL_PINS; pin++) {
      const driven =
        this.outputs.get(pin) ??
        (this.gnd.has(pin) ? false : this.vpp.has(pin) || this.vcc.has(pin) ? true : undefined);
      let level = driven ?? this.pull === "up";
      if (this.options.stuckLow?.includes(pin)) {
        if (driven === true) overcurrent = true;
        level = false;
      } else if (this.options.stuckHigh?.includes(pin)) {
        if (driven === false) overcurrent = true;
        level = true;
      }
      if (this.gnd.has(pin) && this.vpp.has(pin) && this.options.protectionBroken !== "vpp")
        overcurrent = true;
      if (this.gnd.has(pin) && this.vcc.has(pin) && this.options.protectionBroken !== "vcc")
        overcurrent = true;
      levels.push(level);
    }
    return { levels, overcurrent };
  }
}
