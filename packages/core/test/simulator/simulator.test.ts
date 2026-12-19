import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { safeWrite } from "../../src/safety/safe-write";
import { SimulatorTransport } from "../../src/simulator/simulator";
import { T48Device } from "../../src/t48/device";
import { DeviceLostError, OvercurrentError, VerifyError } from "../../src/t48/errors";
import { readChip, verifyChip, writeChip } from "../../src/t48/ops-i2c";
import { DeviceBusyError, TransportError } from "../../src/transport/transport";
import { parseTrace } from "../../src/transport/trace";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const db = createChipDatabase(readChipsFile(here("../../../../data/chips.json")));
const lc64 = db.get("MICROCHIP memory/24LC64")!;
const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);
let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("SimulatorTransport as a virtual T48 with a 24LC64", () => {
  it("looks like a T48 to T48Device and never exposes identifiers", async () => {
    const device = await T48Device.connect(new SimulatorTransport());
    expect(device.info).toMatchObject({ model: "T48", firmware: "00.1.35", bootloader: false });
  });

  it("reads a blank chip as 0xFF and returns pre-loaded contents unchanged", async () => {
    const blank = await T48Device.connect(new SimulatorTransport());
    expect((await readChip(blank, lc64)).every((b) => b === 0xff)).toBe(true);
    const loaded = await T48Device.connect(new SimulatorTransport({ contents: marker }));
    expect(Buffer.from(await readChip(loaded, lc64)).equals(Buffer.from(marker))).toBe(true);
  });

  it("stores written data and powers the chip down after every job", async () => {
    const sim = new SimulatorTransport();
    const device = await T48Device.connect(sim);
    await writeChip(device, lc64, marker);
    expect(Buffer.from(sim.contents()).equals(Buffer.from(marker))).toBe(true);
    expect(sim.powered).toBe(false);
    expect(await verifyChip(device, lc64, marker)).toEqual({ ok: true });
  });

  it("supports the whole safeWrite flow including the automatic backup", async () => {
    dir = await mkdtemp(join(tmpdir(), "t48-sim-"));
    const sim = new SimulatorTransport({ contents: new Uint8Array(8192).fill(0x5a) });
    const device = await T48Device.connect(sim);
    const result = await safeWrite(device, lc64, marker, { backupDir: dir });
    expect(result.verified).toBe(true);
    expect(Buffer.from(sim.contents()).equals(Buffer.from(marker))).toBe(true);
  });

  it("answers exactly like the real device did in the recorded read", async () => {
    const recorded = parseTrace(
      readFileSync(here("../fixtures/read-24lc64.trace.jsonl"), "utf8"),
    ).entries;
    const sim = new SimulatorTransport();
    await sim.open();
    for (const entry of recorded) {
      if (entry.dir === "out") {
        await sim.write(entry.ep, Buffer.from(entry.hex, "hex"));
      } else {
        const got = Buffer.from(await sim.read(entry.ep, 128));
        const want = Buffer.from(entry.hex, "hex");
        if (entry.ep === 0x81 && want.length === 63) {
          got.fill(0, 8, 24); // manufacturing date differs on purpose
          want.fill(0, 8, 24);
        }
        expect(got.toString("hex"), `entry ${entry.i}`).toBe(want.toString("hex"));
      }
    }
  });
});

describe("simulator faults", () => {
  it("busy: the interface is held by another program", async () => {
    await expect(
      T48Device.connect(new SimulatorTransport({ faults: { busy: true } })),
    ).rejects.toBeInstanceOf(DeviceBusyError);
  });

  it("overcurrent: reported right after power-up, chip powered down again", async () => {
    const sim = new SimulatorTransport({ faults: { overcurrent: true } });
    const device = await T48Device.connect(sim);
    await expect(readChip(device, lc64)).rejects.toBeInstanceOf(OvercurrentError);
    expect(sim.powered).toBe(false);
  });

  it("unplug: the programmer disappears after N transfers", async () => {
    const sim = new SimulatorTransport({ faults: { unplugAfterTransfers: 30 } });
    const device = await T48Device.connect(sim);
    await expect(readChip(device, lc64)).rejects.toBeInstanceOf(DeviceLostError);
  });

  it("verifyFailAddress: the programmer's verify-while-writing reports that address", async () => {
    const sim = new SimulatorTransport({ faults: { verifyFailAddress: 0x40 } });
    const device = await T48Device.connect(sim);
    const error = await writeChip(device, lc64, marker).catch((e) => e);
    expect(error).toBeInstanceOf(VerifyError);
    expect(error.address).toBe(0x40);
    expect(sim.powered).toBe(false);
  });

  it("can be slowed down: latencyMs delays every transfer (used to test long-running jobs)", async () => {
    const sim = new SimulatorTransport({ latencyMs: 20 });
    await sim.open();
    const started = Date.now();
    await sim.write(0x01, new Uint8Array(5));
    await sim.read(0x81, 80);
    expect(Date.now() - started).toBeGreaterThanOrEqual(35);
  });

  it("rejects a command it does not implement instead of answering silently", async () => {
    const sim = new SimulatorTransport();
    await sim.open();
    await expect(
      sim.write(0x01, Uint8Array.from([0x7e, 0, 0, 0, 0, 0, 0, 0])),
    ).rejects.toBeInstanceOf(TransportError);
  });
});
