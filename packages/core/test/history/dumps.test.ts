import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DUMP_SCHEMA, DumpHistory, DumpNotFoundError, isDumpId } from "../../src/history/dumps";
import { hash } from "../../src/tools/checksum";
import { testChips } from "../helpers/chips";

const chip = testChips.get("Microchip/24LC64")!;
const at = (minute: number, second = 9): Date => new Date(2026, 11, 19, 14, minute, second);
const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);

let dir: string;
let history: DumpHistory;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "t48-history-"));
  history = new DumpHistory(dir);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("DumpHistory", () => {
  it("stores a read with a sidecar and lists it newest first", async () => {
    const first = await history.add({ chip, kind: "read", data: bytes(1, 2, 3, 4), now: at(5) });
    const second = await history.add({ chip, kind: "read", data: bytes(9, 9), now: at(6) });
    expect(first.duplicate).toBe(false);
    expect(first.record).toEqual({
      id: "24LC64_20261219-140509_read",
      fileName: "24LC64_20261219-140509_read.bin",
      kind: "read",
      chipId: "Microchip/24LC64",
      chipName: "24LC64",
      createdAt: at(5).toISOString(),
      size: 4,
      sha256: hash("sha256", bytes(1, 2, 3, 4)),
      note: "",
      missing: false,
    });
    expect((await readdir(dir)).sort()).toEqual([
      "24LC64_20261219-140509_read.bin",
      "24LC64_20261219-140509_read.json",
      "24LC64_20261219-140609_read.bin",
      "24LC64_20261219-140609_read.json",
    ]);
    expect((await history.list()).map((r) => r.id)).toEqual([second.record.id, first.record.id]);
    expect(JSON.parse(await readFile(join(dir, `${first.record.id}.json`), "utf8")).schema).toBe(
      DUMP_SCHEMA,
    );
  });

  it("never overwrites a dump taken in the same second", async () => {
    const a = await history.add({ chip, kind: "read", data: bytes(1), now: at(5) });
    const b = await history.add({ chip, kind: "read", data: bytes(2), now: at(5) });
    expect(b.record.id).toBe("24LC64_20261219-140509_read_2");
    expect([...(await history.read(a.record.id))]).toEqual([1]);
    expect([...(await history.read(b.record.id))]).toEqual([2]);
  });

  it("keeps every dump when several are added at the same time", async () => {
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => history.add({ chip, kind: "read", data: bytes(n), now: at(5) })),
    );
    expect(new Set(results.map((r) => r.record.id)).size).toBe(5);
    expect(await history.list()).toHaveLength(5);
  });

  it("does not store an identical read twice, but always stores a backup", async () => {
    const a = await history.add({ chip, kind: "read", data: bytes(7, 7), now: at(5) });
    const again = await history.add({ chip, kind: "read", data: bytes(7, 7), now: at(6) });
    expect(again.duplicate).toBe(true);
    expect(again.record.id).toBe(a.record.id);
    const backup = await history.add({ chip, kind: "backup", data: bytes(7, 7), now: at(7) });
    expect(backup.duplicate).toBe(false);
    expect(await history.list()).toHaveLength(2);
    // Only the newest dump of the chip counts: A, B, A is a real history.
    await history.add({ chip, kind: "read", data: bytes(8), now: at(8) });
    const back = await history.add({ chip, kind: "read", data: bytes(7, 7), now: at(9) });
    expect(back.duplicate).toBe(false);
  });

  it("lists old backups without a sidecar, taking chip name and time from the file name", async () => {
    await writeFile(join(dir, "24LC64_20261219-140509.bin"), bytes(1, 2, 3));
    await writeFile(join(dir, "24LC64_SOIC8_20261219-140609_2.bin"), bytes(4));
    await writeFile(join(dir, "24LC64_20261219-140709_read.bin"), bytes(5, 6));
    const list = await history.list();
    expect(list.map((r) => [r.id, r.kind, r.chipName, r.chipId, r.sha256, r.size])).toEqual([
      ["24LC64_20261219-140709_read", "read", "24LC64", null, null, 2],
      ["24LC64_SOIC8_20261219-140609_2", "backup", "24LC64_SOIC8", null, null, 1],
      ["24LC64_20261219-140509", "backup", "24LC64", null, null, 3],
    ]);
    expect(list[2]?.createdAt).toBe(at(5).toISOString());
  });

  it("ignores foreign files and garbage; a sidecar never redirects to another file", async () => {
    await writeFile(join(dir, "notes.txt"), "hello");
    await writeFile(join(dir, "random.bin"), bytes(1)); // not a dump name
    await mkdir(join(dir, "folder_20261219-140509.bin"));
    await writeFile(join(dir, "24LC64_20261219-140509.bin"), bytes(1, 2));
    await writeFile(join(dir, "24LC64_20261219-140509.json"), "{not json");
    await writeFile(join(dir, "Evil_20261219-140609_read.bin"), bytes(3, 3, 3));
    await writeFile(
      join(dir, "Evil_20261219-140609_read.json"),
      JSON.stringify({
        schema: DUMP_SCHEMA,
        kind: "read",
        chipId: "Microchip/24LC64",
        chipName: "Evil",
        createdAt: at(6).toISOString(),
        size: 3,
        sha256: null,
        note: "x",
        path: "/etc/passwd",
        fileName: "../outside.bin",
      }),
    );
    const list = await history.list();
    expect(list.map((r) => r.id).sort()).toEqual([
      "24LC64_20261219-140509",
      "Evil_20261219-140609_read",
    ]);
    const evil = list.find((r) => r.chipName === "Evil")!;
    expect(evil.fileName).toBe("Evil_20261219-140609_read.bin");
    expect([...(await history.read(evil.id))]).toEqual([3, 3, 3]);
  });

  it("marks a record whose data file is gone as missing", async () => {
    const { record } = await history.add({ chip, kind: "read", data: bytes(1, 2), now: at(5) });
    await rm(join(dir, record.fileName));
    const [listed] = await history.list();
    expect(listed).toMatchObject({ id: record.id, missing: true, size: 2 });
    await expect(history.read(record.id)).rejects.toBeInstanceOf(DumpNotFoundError);
  });

  it("shares one instance (and so one lock) per folder", () => {
    expect(DumpHistory.shared(dir)).toBe(DumpHistory.shared(join(dir, ".")));
    expect(DumpHistory.shared(dir)).not.toBe(DumpHistory.shared(join(dir, "other")));
  });

  it("returns an empty list for a folder that does not exist", async () => {
    expect(await new DumpHistory(join(dir, "nope")).list()).toEqual([]);
  });

  it.each(["../x", "a/b", "a\\b", "C:\\x", "x\0y", "", "..", "a..b", ".hidden", "x".repeat(200)])(
    "rejects the id %j everywhere",
    async (id) => {
      expect(isDumpId(id)).toBe(false);
      expect(() => history.path(id)).toThrow();
      await expect(history.read(id)).rejects.toThrow();
      await expect(history.remove(id)).rejects.toThrow();
      await expect(history.setNote(id, "x")).rejects.toThrow();
    },
  );

  it("accepts ordinary ids", () => {
    expect(isDumpId("24LC64_20261219-140509_read_2")).toBe(true);
    expect(isDumpId(5)).toBe(false);
  });

  it("sets a trimmed note (500 characters at most) and removes both files", async () => {
    const { record } = await history.add({ chip, kind: "read", data: bytes(1), now: at(5) });
    expect((await history.setNote(record.id, "  first dump  ")).note).toBe("first dump");
    expect((await history.setNote(record.id, "n".repeat(600))).note).toHaveLength(500);
    expect((await history.list())[0]?.note).toHaveLength(500);
    await history.remove(record.id);
    expect(await readdir(dir)).toEqual([]);
    await history.remove(record.id); // removing twice is fine
    await expect(history.setNote(record.id, "x")).rejects.toBeInstanceOf(DumpNotFoundError);
  });

  it("can attach a note to an old backup that has no sidecar", async () => {
    await writeFile(join(dir, "24LC64_20261219-140509.bin"), bytes(1, 2, 3));
    const noted = await history.setNote("24LC64_20261219-140509", "before the firmware change");
    expect(noted).toMatchObject({ kind: "backup", note: "before the firmware change", size: 3 });
    expect((await history.list())[0]?.note).toBe("before the firmware change");
  });

  it("prune removes only un-noted reads beyond the limits, oldest first, never backups", async () => {
    const backup = await history.add({ chip, kind: "backup", data: bytes(0), now: at(1) });
    const old = await history.add({ chip, kind: "read", data: bytes(1, 1, 1, 1), now: at(2) });
    const keepNote = await history.add({ chip, kind: "read", data: bytes(2, 2, 2, 2), now: at(3) });
    await history.setNote(keepNote.record.id, "keep me");
    const r4 = await history.add({ chip, kind: "read", data: bytes(3, 3, 3, 3), now: at(4) });
    const r5 = await history.add({ chip, kind: "read", data: bytes(4, 4, 4, 4), now: at(5) });
    const r6 = await history.add({ chip, kind: "read", data: bytes(5, 5, 5, 5), now: at(6) });

    expect(await history.prune({ keepReads: 2, maxReadBytes: 1_000_000 })).toEqual([
      r4.record.id,
      old.record.id,
    ]);
    const left = (await history.list()).map((r) => r.id);
    expect(left).toEqual([r6.record.id, r5.record.id, keepNote.record.id, backup.record.id]);

    // The size limit counts too: 8 bytes allow two 4-byte reads, 7 allow one.
    expect(await history.prune({ keepReads: 10, maxReadBytes: 7 })).toEqual([r5.record.id]);
    expect(await readdir(dir)).not.toContain(`${r5.record.id}.bin`);
  });

  it("does not fail a backup when its sidecar cannot be written", async () => {
    await mkdir(join(dir, "24LC64_20261219-140509.json")); // a folder is in the way
    const { record } = await history.add({ chip, kind: "backup", data: bytes(1, 2), now: at(5) });
    expect([...(await readFile(join(dir, record.fileName)))]).toEqual([1, 2]);
    expect((await history.list()).map((r) => r.id)).toContain(record.id);
  });
});
