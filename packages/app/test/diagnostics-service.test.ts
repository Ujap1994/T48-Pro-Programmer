import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SimulatorTransport,
  createChipDatabase,
  type SimulatorOptions,
  type Transport,
} from "@t48/core";
import { readChipsFile } from "@t48/core/chips-file";
import { DeviceService, JobBusyError } from "../src/main/device-service";
import type { DiagEvent } from "../src/shared/api";

const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../data/chips.json", import.meta.url))),
);
const LC64 = "MICROCHIP memory/24LC64";

let dir: string;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  dir = await mkdtemp(join(tmpdir(), "t48-diag-"));
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});

function setup(options: SimulatorOptions = {}) {
  const sim = new SimulatorTransport(options);
  let opened = 0;
  const transport = (): Transport => {
    opened++;
    return sim;
  };
  const service = new DeviceService({
    createTransport: transport,
    chips: db,
    backupDir: () => dir,
    keepReads: () => 0,
  });
  const events: DiagEvent[] = [];
  return { sim, service, events, emit: (e: DiagEvent) => events.push(e), opened: () => opened };
}
const samples = (events: DiagEvent[]) => events.filter((e) => e.type === "sample");

describe("DeviceService: live diagnostics", () => {
  it("samples the pins about every 200 ms and the rails about once a second", async () => {
    const { service, events, emit } = setup();
    const started = await service.startLive({ pulls: "none" }, emit);
    expect(started).toMatchObject({ ok: true, info: { model: "T48" } });
    await vi.advanceTimersByTimeAsync(2000);
    const all = samples(events);
    expect(all.length).toBeGreaterThanOrEqual(10);
    expect(all.length).toBeLessThanOrEqual(12);
    const withRails = all.filter((e) => e.type === "sample" && e.rails);
    expect(withRails.length).toBeGreaterThanOrEqual(2);
    expect(withRails.length).toBeLessThanOrEqual(3);
    expect(withRails[0]).toMatchObject({ rails: { usb: 4.94 } });
    await service.stopLive();
  });

  it("stop ends the session, releases the pins and frees the device", async () => {
    const { sim, service, events, emit } = setup();
    await service.startLive({ pulls: "up" }, emit);
    expect(service.live).toBe(true);
    await service.stopLive();
    expect(service.live).toBe(false);
    expect(sim.driversReset()).toBe(true);
    expect(events.at(-1)).toEqual({ type: "ended", reason: "stopped" });
    const count = events.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(events).toHaveLength(count); // no sample after stop
    expect((await service.runJob({ kind: "read", chipId: LC64 }, () => {})).ok).toBe(true);
  });

  it("a chip job is refused during Live, and Live is refused during a chip job", async () => {
    const { service, emit } = setup();
    await service.startLive({ pulls: "none" }, emit);
    await expect(service.runJob({ kind: "read", chipId: LC64 }, () => {})).rejects.toBeInstanceOf(
      JobBusyError,
    );
    await service.stopLive();
    const job = service.runJob({ kind: "read", chipId: LC64 }, () => {});
    const refused = await service.startLive({ pulls: "none" }, emit);
    expect(refused).toMatchObject({ ok: false, failure: { code: "JOB_BUSY" } });
    await job;
  });

  it("Live is not a job: it does not make the service busy", async () => {
    const { service, emit } = setup();
    await service.startLive({ pulls: "none" }, emit);
    expect(service.busy).toBe(false);
    await service.stopLive();
  });

  it("the background probe returns the last known state while Live runs (no second connection)", async () => {
    const { service, emit, opened } = setup();
    await service.startLive({ pulls: "none" }, emit);
    const connections = opened();
    expect(await service.probe()).toMatchObject({ connected: true, info: { model: "T48" } });
    expect(opened()).toBe(connections);
    await service.stopLive();
  });

  it("changing the pull changes the sampled levels", async () => {
    const { service, events, emit } = setup();
    await service.startLive({ pulls: "none" }, emit);
    await vi.advanceTimersByTimeAsync(250);
    const before = samples(events).at(-1);
    expect(before?.type === "sample" && before.pins.every((l) => !l)).toBe(true);
    await service.setLivePulls("up");
    await vi.advanceTimersByTimeAsync(450);
    const after = samples(events).at(-1);
    expect(after?.type === "sample" && after.pins.every((l) => l)).toBe(true);
    await service.setLivePulls("none");
    await vi.advanceTimersByTimeAsync(450);
    const reset = samples(events).at(-1);
    expect(reset?.type === "sample" && reset.pins.every((l) => !l)).toBe(true);
    await service.stopLive();
  });

  it("an unplugged programmer ends the session with an error event and frees the service", async () => {
    const { service, events, emit } = setup({ faults: { unplugAfterTransfers: 8 } });
    await service.startLive({ pulls: "none" }, emit);
    await vi.advanceTimersByTimeAsync(3000);
    expect(events.at(-1)).toMatchObject({ type: "ended", reason: "error" });
    expect(service.live).toBe(false);
  });

  it("a failing programmer ends the session with an error and still releases the pull resistors", async () => {
    const sim = new SimulatorTransport();
    const writes: number[] = [];
    let broken = false;
    const transport: Transport = {
      open: () => sim.open(),
      close: () => sim.close(),
      write: async (endpoint, data) => {
        writes.push(data[0] ?? -1);
        await sim.write(endpoint, data);
      },
      read: async (endpoint, length) => {
        if (broken) throw new Error("USB transfer failed: broken pipe");
        return sim.read(endpoint, length);
      },
    };
    const service = new DeviceService({
      createTransport: () => transport,
      chips: db,
      backupDir: () => dir,
      keepReads: () => 0,
    });
    const events: DiagEvent[] = [];
    await service.startLive({ pulls: "up" }, (e) => events.push(e));
    expect(sim.driversReset()).toBe(false); // the pull-up is set
    broken = true; // the programmer stops answering, but still accepts writes
    await vi.advanceTimersByTimeAsync(1000);
    expect(events.at(-1)).toMatchObject({ type: "ended", reason: "error" });
    expect(service.live).toBe(false);
    expect(writes.at(-1)).toBe(0x2d); // the last thing sent is the release of the pins
    expect(sim.driversReset()).toBe(true);
  });

  it("a second start while Live runs is refused; stopping when nothing runs is fine", async () => {
    const { service, emit } = setup();
    await service.stopLive();
    await service.startLive({ pulls: "none" }, emit);
    expect(await service.startLive({ pulls: "none" }, emit)).toMatchObject({
      ok: false,
      failure: { code: "JOB_BUSY" },
    });
    await service.stopLive();
  });
});

describe("DeviceService: pin scan", () => {
  it("classifies a stuck pin and leaves the pins released", async () => {
    const { sim, service } = setup({ pins: { stuckLow: [5] } });
    const scan = await service.scan();
    expect(scan).toMatchObject({ ok: true, overcurrent: false });
    if (scan.ok) {
      expect(scan.classes[4]).toBe("held-low");
      expect(scan.classes.filter((c) => c !== "follows")).toHaveLength(1);
    }
    expect(sim.driversReset()).toBe(true);
    expect(service.busy).toBe(false);
  });

  it("scans through the live session when Live runs, and restores the live pull", async () => {
    const { sim, service, events, emit } = setup({ pins: { stuckHigh: [9] } });
    await service.startLive({ pulls: "up" }, emit);
    const scan = await service.scan();
    expect(scan.ok && scan.classes[8]).toBe("held-high");
    await vi.advanceTimersByTimeAsync(450);
    const last = samples(events).at(-1);
    expect(last?.type === "sample" && last.pins.filter((l) => !l)).toHaveLength(0); // pull-up is back
    await service.stopLive();
    expect(sim.driversReset()).toBe(true);
  });
});

describe("DeviceService: self-test", () => {
  it("is refused without the empty-socket confirmation and sends no driver command", async () => {
    const { sim, service, emit } = setup();
    const outcome = await service.selfTest({ socketEmpty: false }, emit);
    expect(outcome).toMatchObject({ ok: false, failure: { code: "SELFTEST_REFUSED" } });
    expect(sim.driverCommands()).toEqual([]);
  });

  it("runs as an exclusive job, reports progress and returns the report", async () => {
    const { sim, service, events, emit } = setup();
    const running = service.selfTest({ socketEmpty: true }, emit);
    expect(service.busy).toBe(true);
    const outcome = await running;
    expect(outcome).toMatchObject({ ok: true, report: { ok: true, errors: 0 } });
    expect(events.some((e) => e.type === "selftest-progress")).toBe(true);
    expect(service.busy).toBe(false);
    expect(sim.driversReset()).toBe(true);
  });

  it("can be cancelled and then still releases the pins", async () => {
    const { sim, service, emit } = setup();
    const running = service.selfTest({ socketEmpty: true }, (e) => {
      emit(e);
      if (e.type === "selftest-progress" && e.done === 5) service.cancel();
    });
    expect(await running).toMatchObject({ ok: false, failure: { code: "ABORTED" } });
    expect(sim.driversReset()).toBe(true);
  });

  it("is refused while Live runs and while a chip job runs", async () => {
    const { sim, service, emit } = setup();
    await service.startLive({ pulls: "none" }, emit);
    expect(await service.selfTest({ socketEmpty: true }, emit)).toMatchObject({
      ok: false,
      failure: { code: "JOB_BUSY" },
    });
    await service.stopLive();
    const job = service.runJob({ kind: "read", chipId: LC64 }, () => {});
    expect(await service.selfTest({ socketEmpty: true }, emit)).toMatchObject({
      ok: false,
      failure: { code: "JOB_BUSY" },
    });
    await job;
    // Ending the live session released the pins (0x2d); nothing was driven (VCC, VPP, GND, set-out).
    expect(sim.driverCommands().filter((c) => c !== 0x2d)).toEqual([]);
  });

  it("reports over-current as a failure that carries the partial report", async () => {
    const { service, emit } = setup({ pins: { stuckLow: [20] } });
    const outcome = await service.selfTest({ socketEmpty: true }, emit);
    expect(outcome).toMatchObject({ ok: false, failure: { code: "OVERCURRENT" } });
    expect(!outcome.ok && outcome.failure.extra?.report).toBeDefined();
  });
});
