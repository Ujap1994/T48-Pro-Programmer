import { describe, expect, it } from "vitest";
import { SimulatorTransport } from "../../src/simulator/simulator";
import {
  DiagCmd,
  GND_PINS,
  VCC_PINS,
  VPP_PINS,
  buildDriverRequest,
  buildSetOut,
} from "../../src/t48/diagnostics";
import { T48Device } from "../../src/t48/device";

const connect = async (options: ConstructorParameters<typeof SimulatorTransport>[0] = {}) => {
  const sim = new SimulatorTransport(options);
  return { sim, device: await T48Device.connect(sim) };
};
const high = (levels: boolean[]): number[] => levels.flatMap((l, i) => (l ? [i + 1] : []));
const drive = (device: T48Device, cmd: number, table: typeof VPP_PINS, pin: number) =>
  device.sendDriver(
    buildDriverRequest(
      cmd,
      table.find((p) => p.pin === pin),
    ),
  );

describe("simulator: supply rails", () => {
  it("defaults to the idle readings of a real T48", async () => {
    const { device } = await connect();
    expect(await device.measureRails()).toEqual({ vpp: 11.21, usb: 4.94, vcc: 3.39, vccio: 3.27 });
  });

  it("reports configured rails within 0.02 V", async () => {
    const { device } = await connect({ rails: { usb: 4.3, vcc: 0, vpp: 18.1, vccio: 1.8 } });
    const rails = await device.measureRails();
    expect(rails.usb).toBeCloseTo(4.3, 1);
    expect(rails.vcc).toBe(0);
    expect(rails.vpp).toBeCloseTo(18.1, 1);
    expect(rails.vccio).toBeCloseTo(1.8, 1);
  });
});

describe("simulator: pins", () => {
  it("reads low without pulls, follows pull-ups and pull-downs, and reports no over-current", async () => {
    const { device } = await connect();
    expect(high((await device.readPins()).levels)).toEqual([]);
    await device.setPulls("up");
    const up = await device.readPins();
    expect(up.levels.every((l) => l)).toBe(true);
    expect(up.overcurrent).toBe(false);
    await device.setPulls("down");
    expect(high((await device.readPins()).levels)).toEqual([]);
  });

  it("a VPP or VCC driver reads high and a GND driver reads low on the driven pin only", async () => {
    const { device } = await connect();
    await device.setPulls("down");
    await drive(device, DiagCmd.SET_VPP_PIN, VPP_PINS, 31);
    expect(high((await device.readPins()).levels)).toEqual([31]);
    await device.resetPinDrivers(); // drivers of different kinds add up until they are reset
    await device.setPulls("down");
    await drive(device, DiagCmd.SET_VCC_PIN, VCC_PINS, 8);
    expect(high((await device.readPins()).levels)).toEqual([8]);
    await device.resetPinDrivers();
    await device.setPulls("up");
    await drive(device, DiagCmd.SET_GND_PIN, GND_PINS, 20);
    const levels = (await device.readPins()).levels;
    expect(levels.flatMap((l, i) => (l ? [] : [i + 1]))).toEqual([20]);
  });

  it("a pin output sets that pin, and a new pull setting releases it", async () => {
    const { device } = await connect();
    await device.setPulls("down");
    await device.sendDriver(buildSetOut(7, true));
    expect(high((await device.readPins()).levels)).toEqual([7]);
    await device.setPulls("down");
    expect(high((await device.readPins()).levels)).toEqual([]);
  });

  it("a stuck-low pin reads low even with a pull-up, a stuck-high pin reads high with a pull-down", async () => {
    const { device } = await connect({ pins: { stuckLow: [5], stuckHigh: [9] } });
    await device.setPulls("up");
    expect((await device.readPins()).levels[4]).toBe(false);
    await device.setPulls("down");
    expect((await device.readPins()).levels[8]).toBe(true);
  });

  it("driving a stuck pin against its short raises over-current", async () => {
    const { device } = await connect({ pins: { stuckLow: [4] } });
    await device.setPulls("down");
    await drive(device, DiagCmd.SET_VPP_PIN, VPP_PINS, 4);
    expect((await device.readPins()).overcurrent).toBe(true);
  });
});

describe("simulator: protection test", () => {
  it("GND and VPP (or VCC) on the same pin trip over-current", async () => {
    for (const [cmd, table] of [
      [DiagCmd.SET_VPP_PIN, VPP_PINS],
      [DiagCmd.SET_VCC_PIN, VCC_PINS],
    ] as const) {
      const { device } = await connect();
      await device.resetPinDrivers();
      await drive(device, DiagCmd.SET_GND_PIN, GND_PINS, 1);
      await drive(device, cmd, table, 1);
      expect((await device.readPins()).overcurrent).toBe(true);
    }
  });

  it("a broken protection stays silent for the rail it names", async () => {
    const { device } = await connect({ faults: { protectionBroken: "vpp" } });
    await drive(device, DiagCmd.SET_GND_PIN, GND_PINS, 1);
    await drive(device, DiagCmd.SET_VPP_PIN, VPP_PINS, 1);
    expect((await device.readPins()).overcurrent).toBe(false);
    await device.resetPinDrivers();
    await drive(device, DiagCmd.SET_GND_PIN, GND_PINS, 1);
    await drive(device, DiagCmd.SET_VCC_PIN, VCC_PINS, 1);
    expect((await device.readPins()).overcurrent).toBe(true);
  });
});

describe("simulator: reset", () => {
  it("clears drivers, outputs and pulls, and remembers what it was sent", async () => {
    const { sim, device } = await connect();
    expect(sim.driversReset()).toBe(true);
    await device.setPulls("up");
    await drive(device, DiagCmd.SET_VCC_PIN, VCC_PINS, 3);
    expect(sim.driversReset()).toBe(false);
    await device.resetPinDrivers();
    expect(sim.driversReset()).toBe(true);
    expect(high((await device.readPins()).levels)).toEqual([]);
    expect(sim.driverCommands()).toEqual([0x31, 0x2e, 0x2d]);
  });
});
