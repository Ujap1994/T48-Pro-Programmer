/**
 * The programmer's hardware self-test, ported from the reference tool (minipro `t48_hardware_check`,
 * GPL-3.0-or-later). It sends exactly the reference tool's requests (see
 * `test/fixtures/selftest-minipro.requests.jsonl`).
 *
 * **It drives the supply rails onto every pin of the socket. It must only ever run with an EMPTY socket.**
 */
import type { T48Device } from "../t48/device";
import {
  DiagCmd,
  GND_PINS,
  VCC_PINS,
  VPP_PINS,
  buildDriverRequest,
  buildReadPinsRequest,
  buildSetOut,
  type PinDriver,
} from "../t48/diagnostics";
import { JobAbortedError, OvercurrentError, T48Error } from "../t48/errors";

/** The self-test was started without the confirmation that the socket is empty. */
export class SelfTestRefusedError extends T48Error {}

export type SelfTestGroup = "vpp" | "vcc" | "gnd" | "logic0" | "logic1" | "ocp-vpp" | "ocp-vcc";

export interface SelfTestCheck {
  id: string;
  group: SelfTestGroup;
  pin?: number;
  ok: boolean;
  message: string;
}

export interface SelfTestReport {
  ok: boolean;
  errors: number;
  checks: SelfTestCheck[];
}

/** Over-current while a pin driver was tested: the test stopped; `report` holds what was checked before. */
export class SelfTestOvercurrentError extends OvercurrentError {
  constructor(
    message: string,
    readonly report: SelfTestReport,
  ) {
    super(message);
  }
}

export interface SelfTestOptions {
  /** Must be `true`: the caller confirms that no chip is in the socket. */
  socketEmpty: boolean;
  signal?: AbortSignal;
  onProgress?(done: number, total: number): void;
}

/** ICSP / J pins (zero-based) that have no I/O line; the reference tool skips them. */
const NO_IO = new Set([51, 53, 55]);
const noIo = (index: number): boolean => NO_IO.has(index);

const TOTAL_STEPS = VPP_PINS.length + VCC_PINS.length + GND_PINS.length + 53 + 53 + 2;

export async function runSelfTest(
  device: T48Device,
  options: SelfTestOptions,
): Promise<SelfTestReport> {
  if (options.socketEmpty !== true) {
    throw new SelfTestRefusedError(
      "The self-test drives voltages onto every pin of the socket. Remove any chip and confirm that the socket is empty.",
    );
  }
  const checks: SelfTestCheck[] = [];
  let done = 0;
  const report = (): SelfTestReport => {
    const errors = checks.filter((c) => !c.ok).length;
    return { ok: errors === 0, errors, checks };
  };
  const step = (): void => {
    if (options.signal?.aborted) throw new JobAbortedError("The self-test was cancelled.");
  };
  const advance = (): void => options.onProgress?.(++done, TOTAL_STEPS);
  const overcurrent = async (what: string): Promise<never> => {
    await device.resetPinDrivers().catch(() => undefined);
    throw new SelfTestOvercurrentError(
      `The programmer reported over-current while testing ${what}. The test was stopped and all pin drivers were released.`,
      report(),
    );
  };
  const others = (
    levels: boolean[],
    skip: number,
    level: boolean,
    group: SelfTestGroup,
    what: string,
  ): void => {
    for (let j = 0; j < levels.length; j++) {
      if (j === skip || noIo(j)) continue;
      if (levels[j] === level) {
        checks.push({
          id: `${group}-${skip + 1}-short-${j + 1}`,
          group,
          pin: j + 1,
          ok: false,
          message: `Pin ${j + 1} shows the tested level while ${what}: shorted?`,
        });
      }
    }
  };

  /** One driver after the other: the driven pin must show the level, all other pins must not. */
  const driverGroup = async (
    group: "vpp" | "vcc" | "gnd",
    cmd: number,
    table: readonly PinDriver[],
    pull: "up" | "down",
    level: boolean,
  ): Promise<void> => {
    await device.resetPinDrivers();
    await device.setPulls(pull);
    for (const pin of table) {
      step();
      await device.sendDriver(buildDriverRequest(cmd, pin));
      const sample = await device.readPins();
      if (sample.overcurrent) await overcurrent(`${group.toUpperCase()} pin driver ${pin.pin}`);
      if (!noIo(pin.pin - 1)) {
        const ok = sample.levels[pin.pin - 1] === level;
        checks.push({
          id: `${group}-${pin.pin}`,
          group,
          pin: pin.pin,
          ok,
          message: `${group.toUpperCase()} driver of pin ${pin.pin}: ${ok ? "good" : "bad"}`,
        });
      }
      others(
        sample.levels,
        pin.pin - 1,
        level,
        group,
        `testing ${group.toUpperCase()} pin ${pin.pin}`,
      );
      advance();
    }
  };

  /** Every pin driven to a level on its own, with the opposite pull on all others. */
  const logicGroup = async (level: boolean): Promise<void> => {
    const group: SelfTestGroup = level ? "logic1" : "logic0";
    for (let i = 0; i < 56; i++) {
      if (noIo(i)) continue;
      step();
      await device.setPulls(level ? "down" : "up");
      await device.sendDriver(buildSetOut(i + 1, level));
      // The reference tool reuses its request buffer: the read-pins request still carries the level and the
      // pin index of the set-out request. The device ignores them; we send the same bytes.
      const request = buildReadPinsRequest();
      request[1] = level ? 1 : 0;
      request[4] = i;
      const sample = await device.readPins(request);
      if (sample.overcurrent) await overcurrent(`logic ${level ? 1 : 0} on pin ${i + 1}`);
      const ok = sample.levels[i] === level;
      checks.push({
        id: `${group}-${i + 1}`,
        group,
        pin: i + 1,
        ok,
        message: `Logic ${level ? 1 : 0} on pin ${i + 1}: ${ok ? "good" : "bad"}`,
      });
      others(sample.levels, i, level, group, `driving logic ${level ? 1 : 0} on pin ${i + 1}`);
      advance();
    }
  };

  /** GND and a supply on the same pin is a short: the programmer's protection must react. */
  const protection = async (group: "ocp-vpp" | "ocp-vcc"): Promise<void> => {
    step();
    const vpp = group === "ocp-vpp";
    await device.sendDriver(buildDriverRequest(DiagCmd.RESET_PIN_DRIVERS, undefined, 10));
    await device.sendDriver(buildDriverRequest(DiagCmd.SET_GND_PIN, GND_PINS[0], 10));
    await device.sendDriver(
      vpp
        ? buildDriverRequest(DiagCmd.SET_VPP_PIN, VPP_PINS[7], 10)
        : buildDriverRequest(DiagCmd.SET_VCC_PIN, VCC_PINS[0], 10),
    );
    const sample = await device.readPins();
    checks.push({
      id: group,
      group,
      ok: sample.overcurrent,
      message: `${vpp ? "VPP" : "VCC"} over-current protection ${sample.overcurrent ? "is OK" : "FAILED"}`,
    });
    advance();
  };

  let completed = false;
  try {
    await driverGroup("vpp", DiagCmd.SET_VPP_PIN, VPP_PINS, "down", true);
    await driverGroup("vcc", DiagCmd.SET_VCC_PIN, VCC_PINS, "down", true);
    await driverGroup("gnd", DiagCmd.SET_GND_PIN, GND_PINS, "up", false);
    await logicGroup(false);
    await logicGroup(true);
    await protection("ocp-vpp");
    await protection("ocp-vcc");
    await device.sendDriver(buildDriverRequest(DiagCmd.RESET_PIN_DRIVERS, undefined, 10));
    completed = true;
    return report();
  } finally {
    // Whatever happened, release the pins (the normal end already did).
    if (!completed) await device.resetPinDrivers().catch(() => undefined);
  }
}
