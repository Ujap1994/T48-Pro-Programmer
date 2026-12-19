/**
 * Real-device test (opt-in): needs a T48 on USB with a 24LC64 in the socket and
 * no other program holding the programmer.
 *
 *   T48_HARDWARE=1 npx vitest run packages/core/test/hardware
 *
 * Never runs in CI. The write test backs up the chip first and always restores it.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { T48Device } from "../../src/t48/device";
import { safeWrite } from "../../src/safety/safe-write";
import { readChip, verifyChip, writeChip } from "../../src/t48/ops-i2c";
import { UsbTransport } from "../../src/transport/usb";
import { nodeUsbBackend } from "../../src/transport/usb-node";
import { parseTrace } from "../../src/transport/trace";
import { Recorder } from "../helpers/recorder";

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));
const enabled = process.env.T48_HARDWARE === "1";
const goldenPath = here("../../../../local/24lc64.golden.bin");
const db = createChipDatabase(readChipsFile(here("../../../../data/chips.json")));
const lc64 = db.get("MICROCHIP memory/24LC64")!;
const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);

/** Outgoing transfers of minipro's real write transaction (its preliminary check and verify read excluded). */
const miniproWriteOutgoing = (): string[] => {
  const entries = parseTrace(
    readFileSync(here("../fixtures/write-24lc64.trace.jsonl"), "utf8"),
  ).entries;
  const ends = entries.flatMap((e, i) =>
    e.dir === "out" && e.ep === 1 && e.hex.startsWith("04") ? [i] : [],
  );
  return entries
    .slice(6, ends[1]! + 1)
    .filter((e) => e.dir === "out")
    .map((e) => `${e.ep}:${e.hex}`);
};

const outgoing = (path: string): string[] =>
  parseTrace(readFileSync(here(path), "utf8"))
    .entries.filter((e) => e.dir === "out")
    .map((e) => `${e.ep}:${e.hex}`);

describe.skipIf(!enabled)("real T48 with a 24LC64 (opt-in: T48_HARDWARE=1)", () => {
  let recorder: Recorder;
  let device: T48Device;

  beforeAll(async () => {
    recorder = new Recorder(new UsbTransport(nodeUsbBackend));
    device = await T48Device.connect(recorder);
  });

  afterAll(async () => {
    await device?.close();
  });

  it("is a T48 in normal (non-bootloader) mode", () => {
    expect(device.info).toMatchObject({ model: "T48", bootloader: false });
    expect(device.info.supplyVoltage).toBeGreaterThan(4.5);
  });

  it("reads the chip with exactly the bytes minipro sends", async () => {
    const before = recorder.writes.length;
    const data = await readChip(device, lc64);
    expect(data).toHaveLength(8192);
    if (existsSync(goldenPath))
      expect(Buffer.from(data).equals(readFileSync(goldenPath))).toBe(true);
    const sent = recorder.writes
      .slice(before)
      .map((w) => `${w.endpoint}:${Buffer.from(w.data).toString("hex")}`);
    // minipro's recording starts with the version request, which connect() already sent.
    expect(sent).toEqual(outgoing("../fixtures/read-24lc64.trace.jsonl").slice(1));
  }, 60_000);

  it("writes a marker pattern, verifies it, and restores the original contents", async () => {
    const backup = await readChip(device, lc64);
    try {
      const before = recorder.writes.length;
      await writeChip(device, lc64, marker);
      const sent = recorder.writes
        .slice(before)
        .map((w) => `${w.endpoint}:${Buffer.from(w.data).toString("hex")}`);
      expect(sent).toEqual(miniproWriteOutgoing());
      expect(await verifyChip(device, lc64, marker)).toEqual({ ok: true });
    } finally {
      await writeChip(device, lc64, backup);
    }
    expect(await verifyChip(device, lc64, backup)).toEqual({ ok: true });
  }, 120_000);

  it("safeWrite backs up the chip first, writes, verifies; the backup restores the original", async () => {
    const dir = await mkdtemp(join(tmpdir(), "t48-hw-"));
    const original = await readChip(device, lc64);
    try {
      const result = await safeWrite(device, lc64, marker, { backupDir: dir });
      expect(result.verified).toBe(true);
      expect(Buffer.from(await readFile(result.backup.path)).equals(Buffer.from(original))).toBe(
        true,
      );
    } finally {
      await writeChip(device, lc64, original);
      await rm(dir, { recursive: true, force: true });
    }
    expect(await verifyChip(device, lc64, original)).toEqual({ ok: true });
  }, 120_000);
});
