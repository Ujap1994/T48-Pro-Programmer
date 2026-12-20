import { describe, expect, it } from "vitest";
import { assessUsbVoltage, classifyPin, scanPins } from "../../src/diagnostics/analysis";
import { SimulatorTransport } from "../../src/simulator/simulator";
import { T48Device } from "../../src/t48/device";

describe("assessUsbVoltage", () => {
  it.each([
    [5.0, "ok"],
    [4.75, "ok"],
    [5.25, "ok"],
    [4.74, "low"],
    [4.5, "low"],
    [4.49, "bad"],
    [0, "bad"],
    [5.26, "high"],
    [6.2, "high"],
    [Number.NaN, "bad"],
  ] as const)("%f V is %s", (volts, level) => {
    expect(assessUsbVoltage(volts)).toBe(level);
  });
});

describe("classifyPin", () => {
  it("compares the pull-down sample with the pull-up sample", () => {
    expect(classifyPin(false, true)).toBe("follows");
    expect(classifyPin(false, false)).toBe("held-low");
    expect(classifyPin(true, true)).toBe("held-high");
    expect(classifyPin(true, false)).toBe("unstable");
  });
});

describe("scanPins", () => {
  it("finds every pin following the pulls on a healthy socket and releases the pins afterwards", async () => {
    const sim = new SimulatorTransport();
    const device = await T48Device.connect(sim);
    const scan = await scanPins(device);
    expect(scan.classes).toHaveLength(56);
    expect(scan.classes.every((c) => c === "follows")).toBe(true);
    expect(scan.overcurrent).toBe(false);
    expect(sim.driversReset()).toBe(true);
    expect(sim.driverCommands()).toEqual([0x32, 0x31, 0x2d]);
  });

  it("names the stuck pins", async () => {
    const sim = new SimulatorTransport({ pins: { stuckLow: [5], stuckHigh: [9] } });
    const scan = await scanPins(await T48Device.connect(sim));
    expect(scan.classes[4]).toBe("held-low");
    expect(scan.classes[8]).toBe("held-high");
    expect(scan.classes.filter((c) => c !== "follows")).toHaveLength(2);
  });
});
