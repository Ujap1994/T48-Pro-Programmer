import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createChipDatabase, rowsToFile } from "../../src/chips/database";
import { backupFileName, saveBackup } from "../../src/safety/backup";

const db = createChipDatabase(
  rowsToFile(
    [
      {
        manufacturer: "Microchip",
        names: "24LC64,24LC64@SOIC8",
        type: 1,
        protocolId: 1,
        variant: 0x1a01,
        readBuffer: 0x80,
        writeBuffer: 0x20,
        codeSize: 0x2000,
        dataSize: 0,
        dataSize2: 0,
        pageSize: 0x20,
        pagesPerBlock: 0,
        chipId: 0,
        voltages: 0,
        pulseDelay: 0x2710,
        flags: 0,
        chipInfo: 0,
        pinMap: 0x806b,
        packageDetails: 0x08000b00,
        config: null,
      },
    ],
    "test",
  ),
);
const now = new Date(2026, 11, 19, 14, 5, 9);
let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("backups", () => {
  it("names files <chip>_<YYYYMMDD-HHMMSS>.bin with file-system-safe characters", () => {
    expect(backupFileName(db.get("Microchip/24LC64")!, now)).toBe("24LC64_20261219-140509.bin");
    expect(backupFileName(db.get("Microchip/24LC64@SOIC8")!, now)).toBe(
      "24LC64_SOIC8_20261219-140509.bin",
    );
  });

  it("writes the data into the folder (created if missing) and returns path and file name", async () => {
    dir = await mkdtemp(join(tmpdir(), "t48-backup-"));
    const target = join(dir, "nested", "backups");
    const data = Uint8Array.from([1, 2, 3, 4]);
    const saved = await saveBackup(target, db.get("Microchip/24LC64")!, data, now);
    expect(saved.fileName).toBe("24LC64_20261219-140509.bin");
    expect(saved.path).toBe(join(target, saved.fileName));
    expect([...(await readFile(saved.path))]).toEqual([1, 2, 3, 4]);
  });

  it("also writes a t48-dump/1 sidecar with the chip id", async () => {
    dir = await mkdtemp(join(tmpdir(), "t48-backup-"));
    const saved = await saveBackup(
      dir,
      db.get("Microchip/24LC64")!,
      Uint8Array.from([1, 2, 3, 4]),
      now,
    );
    const sidecar = JSON.parse(await readFile(join(dir, "24LC64_20261219-140509.json"), "utf8"));
    expect(sidecar).toMatchObject({
      schema: "t48-dump/1",
      kind: "backup",
      chipId: "Microchip/24LC64",
      chipName: "24LC64",
      size: 4,
    });
    expect(saved.id).toBe("24LC64_20261219-140509");
  });

  it("never overwrites an existing backup taken in the same second", async () => {
    dir = await mkdtemp(join(tmpdir(), "t48-backup-"));
    const chip = db.get("Microchip/24LC64")!;
    const first = await saveBackup(dir, chip, Uint8Array.from([1]), now);
    const second = await saveBackup(dir, chip, Uint8Array.from([2]), now);
    expect(second.path).not.toBe(first.path);
    expect(second.fileName).toBe("24LC64_20261219-140509_2.bin");
    expect([...(await readFile(first.path))]).toEqual([1]);
  });
});
