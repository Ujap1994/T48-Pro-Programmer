import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runSelfTest, SelfTestRefusedError } from "../../src/diagnostics/selftest";
import { SimulatorTransport } from "../../src/simulator/simulator";
import { T48Device } from "../../src/t48/device";
import { DeviceLostError, JobAbortedError, OvercurrentError } from "../../src/t48/errors";
import { Recorder } from "../helpers/recorder";

const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Every request the reference tool (`minipro -t`) sends to a healthy T48 with an empty socket. */
const REFERENCE: string[] = readFileSync(
  fileURLToPath(new URL("../fixtures/selftest-minipro.requests.jsonl", import.meta.url)),
  "utf8",
)
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => (JSON.parse(line) as { hex: string }).hex);

async function setup(options: ConstructorParameters<typeof SimulatorTransport>[0] = {}) {
  const sim = new SimulatorTransport(options);
  const recorder = new Recorder(sim);
  const device = await T48Device.connect(recorder);
  return { sim, recorder, device };
}
const requests = (recorder: Recorder): string[] =>
  recorder.writes.filter((w) => w.endpoint === 0x01).map((w) => hex(w.data));

describe("runSelfTest: safety", () => {
  it("refuses without the empty-socket confirmation and sends no driver command", async () => {
    const { recorder, device } = await setup();
    for (const options of [{ socketEmpty: false }, {} as { socketEmpty: boolean }]) {
      await expect(runSelfTest(device, options)).rejects.toBeInstanceOf(SelfTestRefusedError);
    }
    expect(recorder.commands()).toEqual([0x00]); // the version query of connect, nothing else
  });
});

describe("runSelfTest: against a healthy simulated programmer", () => {
  it("sends exactly the requests of the reference tool, byte for byte and in order", async () => {
    const { recorder, device } = await setup();
    await runSelfTest(device, { socketEmpty: true });
    const sent = requests(recorder);
    expect(sent).toHaveLength(REFERENCE.length);
    const firstDifference = sent.findIndex((message, i) => message !== REFERENCE[i]);
    expect(firstDifference).toBe(-1);
  });

  it("passes with no errors, one check per tested driver and pin, and reports progress", async () => {
    const { sim, device } = await setup();
    const progress: [number, number][] = [];
    const report = await runSelfTest(device, {
      socketEmpty: true,
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(report).toMatchObject({ ok: true, errors: 0 });
    expect(report.checks).toHaveLength(192);
    expect(report.checks.every((c) => c.ok)).toBe(true);
    const groups = new Set(report.checks.map((c) => c.group));
    expect([...groups].sort()).toEqual([
      "gnd",
      "logic0",
      "logic1",
      "ocp-vcc",
      "ocp-vpp",
      "vcc",
      "vpp",
    ]);
    expect(progress.at(-1)).toEqual([194, 194]);
    expect(progress.every(([done], i) => i === 0 || done >= progress[i - 1]![0])).toBe(true);
    expect(sim.driversReset()).toBe(true);
  });
});

describe("runSelfTest: faults", () => {
  it("reports a broken over-current protection as a failed check, not as an exception", async () => {
    const { device } = await setup({ faults: { protectionBroken: "vpp" } });
    const report = await runSelfTest(device, { socketEmpty: true });
    expect(report.ok).toBe(false);
    expect(report.errors).toBe(1);
    expect(report.checks.filter((c) => !c.ok).map((c) => c.group)).toEqual(["ocp-vpp"]);
  });

  it("a pin shorted to GND is reported, and driving it high stops the test with over-current", async () => {
    const { sim, device } = await setup({ pins: { stuckLow: [20] } });
    const error = await runSelfTest(device, { socketEmpty: true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OvercurrentError);
    const partial = (
      error as { report: { checks: { ok: boolean; pin?: number; group: string }[] } }
    ).report;
    expect(partial.checks.some((c) => !c.ok && c.pin === 20 && c.group === "gnd")).toBe(true);
    expect(sim.driversReset()).toBe(true);
  });

  it("an abort stops at once and still resets the drivers", async () => {
    const { sim, device } = await setup();
    const controller = new AbortController();
    const outcome = runSelfTest(device, {
      socketEmpty: true,
      signal: controller.signal,
      onProgress: (done) => {
        if (done === 5) controller.abort();
      },
    });
    await expect(outcome).rejects.toBeInstanceOf(JobAbortedError);
    expect(sim.driversReset()).toBe(true);
  });

  it("a transport failure in the middle still tries to reset the drivers", async () => {
    const { recorder, device } = await setup();
    recorder.failAfter(10, new Error("USB transfer failed: device disconnected"));
    await expect(runSelfTest(device, { socketEmpty: true })).rejects.toBeInstanceOf(
      DeviceLostError,
    );
    expect(recorder.commands().at(-1)).toBe(0x2d);
  });
});
