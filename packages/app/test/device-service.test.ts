import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DumpHistory,
  DeviceBusyError,
  DeviceNotFoundError,
  SimulatorTransport,
  createChipDatabase,
  type SimulatorOptions,
  type Transport,
} from "@t48/core";
import { readChipsFile } from "@t48/core/chips-file";
import { DeviceService, JobBusyError } from "../src/main/device-service";
import type { JobEvent } from "../src/shared/api";

const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../data/chips.json", import.meta.url))),
);
const LC64 = "MICROCHIP memory/24LC64";
const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "t48-service-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function service(options: SimulatorOptions = {}, transport?: () => Transport) {
  const sim = new SimulatorTransport(options);
  return {
    sim,
    service: new DeviceService({
      createTransport: transport ?? (() => sim),
      chips: db,
      backupDir: () => dir,
      now: () => new Date(2026, 11, 19, 14, 5, 9),
    }),
  };
}

describe("DeviceService.probe", () => {
  it("reports a connected T48", async () => {
    const state = await service().service.probe();
    expect(state).toMatchObject({ connected: true, info: { model: "T48" } });
  });

  it("explains why there is no connection (busy, not found)", async () => {
    expect((await service({ faults: { busy: true } }).service.probe()).error?.code).toBe(
      "DEVICE_BUSY",
    );
    const missing = service({}, () => ({
      open: () => Promise.reject(new DeviceNotFoundError("none")),
      close: async () => {},
      write: async () => {},
      read: async () => new Uint8Array(),
    }));
    expect(await missing.service.probe()).toMatchObject({
      connected: false,
      error: { code: "DEVICE_NOT_FOUND" },
    });
  });
});

describe("DeviceService: the interface is exclusive", () => {
  it("never lets the background probe collide with a job that starts at the same moment", async () => {
    let inUse = false;
    const sim = new SimulatorTransport();
    const exclusive = (): Transport => ({
      open: async () => {
        if (inUse) throw new DeviceBusyError("The interface is already claimed.");
        inUse = true;
        await sim.open();
      },
      close: async () => {
        inUse = false;
        await sim.close();
      },
      write: (endpoint, data) => sim.write(endpoint, data),
      read: (endpoint, length) => sim.read(endpoint, length),
    });
    const { service: s } = service({}, exclusive);
    const probe = s.probe(); // in flight while the user presses "Read chip"
    const outcome = await s.runJob({ kind: "read", chipId: LC64 }, () => {});
    await probe;
    expect(outcome.ok).toBe(true);
  });

  it("shares one probe between simultaneous callers", async () => {
    let opened = 0;
    const sim = new SimulatorTransport();
    const counting = (): Transport => ({
      open: async () => {
        opened++;
        await sim.open();
      },
      close: () => sim.close(),
      write: (endpoint, data) => sim.write(endpoint, data),
      read: (endpoint, length) => sim.read(endpoint, length),
    });
    const { service: s } = service({}, counting);
    await Promise.all([s.probe(), s.probe(), s.probe()]);
    expect(opened).toBe(1);
  });
});

describe("DeviceService.runJob", () => {
  it("reads a chip and reports monotonic progress up to the chip size", async () => {
    const { service: s } = service({ contents: marker });
    const events: JobEvent[] = [];
    const outcome = await s.runJob({ kind: "read", chipId: LC64 }, (e) => events.push(e));
    expect(outcome).toMatchObject({ ok: true, result: { kind: "read" } });
    expect(outcome.ok && outcome.result.kind === "read" && outcome.result.data.length).toBe(8192);
    const progress = events
      .filter((e) => e.type === "progress")
      .map((e) => (e as { done: number }).done);
    expect(progress.at(-1)).toBe(8192);
    expect(progress.every((d, i) => i === 0 || d >= progress[i - 1]!)).toBe(true);
    expect(events[0]).toEqual({ type: "started", kind: "read", chipId: LC64 });
    expect(s.busy).toBe(false);
  });

  it("writes with an automatic backup and passes through the phases in order", async () => {
    const { service: s, sim } = service();
    const phases: string[] = [];
    const outcome = await s.runJob({ kind: "write", chipId: LC64, data: marker }, (e) => {
      if (e.type === "phase") phases.push(e.phase);
    });
    expect(phases).toEqual(["preflight", "backup", "write", "verify"]);
    expect(outcome).toMatchObject({
      ok: true,
      result: { kind: "write", backupFileName: "24LC64_20261219-140509.bin" },
    });
    expect(Buffer.from(sim.contents()).equals(Buffer.from(marker))).toBe(true);
  });

  it("reports a verify mismatch as a result, not as a failure", async () => {
    const { service: s } = service({ contents: marker });
    const other = Uint8Array.from(marker);
    other[7] = (other[7] ?? 0) ^ 0xff;
    expect(await s.runJob({ kind: "verify", chipId: LC64, data: other }, () => {})).toMatchObject({
      ok: true,
      result: { kind: "verify", ok: false, firstMismatch: 7 },
    });
  });

  it("allows only one job at a time", async () => {
    const { service: s } = service();
    const first = s.runJob({ kind: "read", chipId: LC64 }, () => {});
    expect(s.busy).toBe(true);
    await expect(s.runJob({ kind: "read", chipId: LC64 }, () => {})).rejects.toBeInstanceOf(
      JobBusyError,
    );
    await first;
    expect(s.busy).toBe(false);
  });

  it("cancels cleanly and stays usable afterwards", async () => {
    const { service: s, sim } = service();
    const outcome = await s.runJob({ kind: "read", chipId: LC64 }, (e) => {
      if (e.type === "progress" && e.done >= 256) s.cancel();
    });
    expect(outcome).toMatchObject({ ok: false, failure: { code: "ABORTED" } });
    expect(sim.powered).toBe(false);
    expect((await s.runJob({ kind: "read", chipId: LC64 }, () => {})).ok).toBe(true);
  });

  it("turns device problems into failures with stable codes", async () => {
    const oc = await service({ faults: { overcurrent: true } }).service.runJob(
      { kind: "read", chipId: LC64 },
      () => {},
    );
    expect(oc).toMatchObject({ ok: false, failure: { code: "OVERCURRENT" } });
    const busy = await service({ faults: { busy: true } }).service.runJob(
      { kind: "read", chipId: LC64 },
      () => {},
    );
    expect(busy).toMatchObject({ ok: false, failure: { code: "DEVICE_BUSY" } });
  });

  it("rejects an unknown chip and data of the wrong size", async () => {
    const { service: s, sim } = service();
    expect(await s.runJob({ kind: "read", chipId: "Nobody/NOCHIP" }, () => {})).toMatchObject({
      ok: false,
      failure: { code: "UNKNOWN_CHIP" },
    });
    expect(
      await s.runJob({ kind: "write", chipId: LC64, data: new Uint8Array(100) }, () => {}),
    ).toMatchObject({ ok: false, failure: { code: "INVALID_DATA" } });
    expect(sim.contents().every((b) => b === 0xff)).toBe(true);
  });
});

describe("DeviceService: dump history", () => {
  /** A service whose clock moves one second per job and whose history settings can be chosen. */
  function historyService(options: { keepReads?: number; contents?: Uint8Array; folder?: string }) {
    const sim = new SimulatorTransport({ contents: options.contents });
    let tick = 0;
    return {
      sim,
      service: new DeviceService({
        createTransport: () => sim,
        chips: db,
        backupDir: () => options.folder ?? dir,
        keepReads: () => options.keepReads ?? 50,
        now: () => new Date(2026, 11, 19, 14, 5, 9 + tick++),
      }),
    };
  }
  const read = (s: DeviceService) => s.runJob({ kind: "read", chipId: LC64 }, () => {});
  const write = (s: DeviceService, data: Uint8Array) =>
    s.runJob({ kind: "write", chipId: LC64, data }, () => {});
  const withByte = (value: number): Uint8Array =>
    Uint8Array.from(marker, (b, i) => (i === 0 ? value : b));

  it("stores a read in the history and reports it as saved", async () => {
    const { service: s } = historyService({ contents: marker });
    const outcome = await read(s);
    expect(outcome.ok && outcome.result.kind === "read" && outcome.result.saved).toMatchObject({
      duplicate: false,
    });
    const [record] = await new DumpHistory(dir).list();
    expect(record).toMatchObject({ kind: "read", chipId: LC64, size: 8192 });
    expect([...(await new DumpHistory(dir).read(record!.id))]).toEqual([...marker]);
  });

  it("stores one dump when the same chip is read twice, unchanged", async () => {
    const { service: s } = historyService({ contents: marker });
    await read(s);
    const again = await read(s);
    expect(again.ok && again.result.kind === "read" && again.result.saved?.duplicate).toBe(true);
    expect(await new DumpHistory(dir).list()).toHaveLength(1);
  });

  it("keepReads 0 stores nothing and prunes nothing", async () => {
    const existing = await new DumpHistory(dir).add({
      chip: db.get(LC64)!,
      kind: "read",
      data: withByte(1),
      now: new Date(2026, 11, 1),
    });
    const { service: s } = historyService({ contents: marker, keepReads: 0 });
    const outcome = await read(s);
    expect(outcome.ok && outcome.result.kind === "read" && outcome.result.saved).toBeUndefined();
    expect((await new DumpHistory(dir).list()).map((r) => r.id)).toEqual([existing.record.id]);
  });

  it("does not fail a read when the history cannot be written, and says so", async () => {
    const blocker = join(dir, "not-a-folder");
    await writeFile(blocker, "x");
    const { service: s } = historyService({ contents: marker, folder: join(blocker, "history") });
    const outcome = await read(s);
    expect(outcome.ok).toBe(true);
    if (outcome.ok && outcome.result.kind === "read") {
      expect(outcome.result.data.length).toBe(8192);
      expect(outcome.result.saved).toBeUndefined();
      expect(outcome.result.saveError).toEqual(expect.any(String));
    }
  });

  it("keeps the newest reads (keepReads 2) and never touches the backups", async () => {
    const { service: s } = historyService({ keepReads: 2 });
    await read(s); // blank
    await write(s, withByte(1)); // backup of blank
    await read(s);
    await write(s, withByte(2)); // backup of the first image
    await read(s);
    const list = await new DumpHistory(dir).list();
    expect(list.filter((r) => r.kind === "backup")).toHaveLength(2);
    const reads = list.filter((r) => r.kind === "read");
    expect(reads).toHaveLength(2);
    const newest = await new DumpHistory(dir).read(reads[0]!.id);
    expect(newest[0]).toBe(2);
    const older = await new DumpHistory(dir).read(reads[1]!.id);
    expect(older[0]).toBe(1);
  });

  it("never touches the chip when the backup before a write cannot be saved", async () => {
    const blocker = join(dir, "not-a-folder");
    await writeFile(blocker, "x");
    const { service: s, sim } = historyService({ folder: join(blocker, "backups") });
    const outcome = await write(s, marker);
    expect(outcome.ok).toBe(false);
    expect(sim.contents().every((b) => b === 0xff)).toBe(true);
  });

  it("leaves the backup of a write in the history, with the chip id", async () => {
    const { service: s } = historyService({});
    const outcome = await write(s, marker);
    const name = outcome.ok && outcome.result.kind === "write" ? outcome.result.backupFileName : "";
    const [record] = await new DumpHistory(dir).list();
    expect(record).toMatchObject({ kind: "backup", chipId: LC64, fileName: name });
  });
});
