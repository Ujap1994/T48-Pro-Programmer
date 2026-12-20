import { describe, expect, it } from "vitest";
import { SimulatorTransport, type SimulatorOptions } from "@t48/core";
import { run } from "../src/run";

async function cli(args: string[], sim: SimulatorOptions = {}) {
  const transport = new SimulatorTransport(sim);
  let stdout = "";
  let stderr = "";
  const code = await run(
    args,
    { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) },
    { createTransport: () => transport },
  );
  return { code, stdout, stderr, sim: transport, json: () => JSON.parse(stdout) };
}
/** VCC, VPP and GND pin drivers and pin outputs connect supplies to pins; pulls and reset do not. */
const DRIVING = new Set([0x2e, 0x2f, 0x30, 0x36]);
const drivesAnything = (sim: SimulatorTransport): boolean =>
  sim.driverCommands().some((c) => DRIVING.has(c));

describe("t48 diag", () => {
  it("prints firmware, rails, the USB verdict and the pins as JSON, without any identifier", async () => {
    const r = await cli(["diag", "--simulator", "--json"]);
    expect(r.code).toBe(0);
    const out = r.json();
    expect(out).toMatchObject({
      ok: true,
      command: "diag",
      device: { firmware: "00.1.35" },
      rails: { usb: 4.94, vpp: 11.21, vcc: 3.39, vccio: 3.27 },
      usb: { level: "ok" },
      overcurrent: false,
      pulls: "none",
    });
    expect(out.pins).toHaveLength(56);
    expect(out.pins.every((p: boolean) => p === false)).toBe(true);
    expect(r.stdout).not.toMatch(/serial/i);
    expect(r.sim.driversReset()).toBe(true);
  });

  it("calls a weak USB port bad and says so in the text output", async () => {
    const r = await cli(["diag", "--simulator", "--json"], { rails: { usb: 4.3 } });
    expect(r.json().usb.level).toBe("bad");
    const text = await cli(["diag", "--simulator"], { rails: { usb: 4.3 } });
    expect(text.stdout).toMatch(/4\.30 V/);
    expect(text.stdout).toMatch(/too low/i);
  });

  it("--pulls up samples the pins with pull-ups and releases them afterwards", async () => {
    const r = await cli(["diag", "--pulls", "up", "--simulator", "--json"]);
    expect(r.json().pins.every((p: boolean) => p === true)).toBe(true);
    expect(r.sim.driversReset()).toBe(true);
    expect(drivesAnything(r.sim)).toBe(false);
  });

  it("rejects an unknown pull mode", async () => {
    const r = await cli(["diag", "--pulls", "sideways", "--simulator", "--json"]);
    expect(r.code).toBe(2);
  });

  it("--scan names stuck pins and exits 5; a clean socket exits 0", async () => {
    const clean = await cli(["diag", "--scan", "--simulator", "--json"]);
    expect(clean.code).toBe(0);
    expect(clean.json().scan.stuck).toEqual([]);
    const stuck = await cli(["diag", "--scan", "--simulator", "--json"], {
      pins: { stuckLow: [5], stuckHigh: [9] },
    });
    expect(stuck.code).toBe(5);
    expect(stuck.json().scan.stuck).toEqual([
      { pin: 5, class: "held-low" },
      { pin: 9, class: "held-high" },
    ]);
    expect(stuck.json().scan.note).toMatch(/not a contact test/i);
  });

  it("never drives a pin", async () => {
    const r = await cli(["diag", "--scan", "--simulator", "--json"]);
    expect(drivesAnything(r.sim)).toBe(false);
  });
});

describe("t48 selftest", () => {
  it("exits 2 without --socket-empty and sends no driver command", async () => {
    const r = await cli(["selftest", "--simulator", "--json"]);
    expect(r.code).toBe(2);
    expect(r.json().error.code).toBe("SELFTEST_REFUSED");
    expect(r.sim.driverCommands()).toEqual([]);
  });

  it("passes on a healthy simulated programmer", async () => {
    const r = await cli(["selftest", "--socket-empty", "--simulator", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({
      ok: true,
      command: "selftest",
      errors: 0,
      total: 192,
      failed: [],
    });
    expect(r.sim.driversReset()).toBe(true);
  });

  it("exits 5 and names the failed check when the protection is broken", async () => {
    const r = await cli(["selftest", "--socket-empty", "--simulator", "--json"], {
      faults: { protectionBroken: "vpp" },
    });
    expect(r.code).toBe(5);
    expect(r.json()).toMatchObject({ ok: false, errors: 1 });
    expect(r.json().failed.map((c: { group: string }) => c.group)).toEqual(["ocp-vpp"]);
  });

  it("exits 6 on over-current and keeps what was checked before", async () => {
    const r = await cli(["selftest", "--socket-empty", "--simulator", "--json"], {
      pins: { stuckLow: [20] },
    });
    expect(r.code).toBe(6);
    expect(r.json().error.code).toBe("OVERCURRENT");
    expect(r.json().report.checks.length).toBeGreaterThan(0);
    expect(r.sim.driversReset()).toBe(true);
  });

  it("speaks German with --lang de", async () => {
    const r = await cli(["selftest", "--socket-empty", "--simulator", "--lang", "de"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/Selbsttest bestanden/);
  });
});
