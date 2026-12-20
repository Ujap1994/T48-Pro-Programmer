import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createChipDatabase, parseProfile } from "@t48/core";
import { readChipsFile } from "@t48/core/chips-file";
import { ProfileService, isProfileId } from "../src/main/profiles";

const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../data/chips.json", import.meta.url))),
);
const LC64 = "MICROCHIP memory/24LC64";
const listed = db.chips.find((c) => c.support === "listed")!;
const image = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);

let root: string;
let profilesDir: string;
let picks: { open: (string | null)[]; save: (string | null)[]; suggested: string[] };

function service(maxImageBytes?: number): ProfileService {
  return new ProfileService({
    maxImageBytes,
    dir: profilesDir,
    chips: db,
    pickOpenPath: async () => picks.open.shift() ?? null,
    pickSavePath: async (suggested) => {
      picks.suggested.push(suggested);
      return picks.save.shift() ?? null;
    },
    now: () => new Date(Date.UTC(2026, 11, 20, 10, 0, 0)),
  });
}
async function file(name: string, data: Uint8Array = image): Promise<string> {
  const path = join(root, name);
  await writeFile(path, data);
  return path;
}
const stored = async (): Promise<string[]> =>
  (await readdir(profilesDir).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "t48-profiles-"));
  profilesDir = join(root, "profiles");
  picks = { open: [], save: [], suggested: [] };
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("ProfileService.create", () => {
  it("creates a read profile without an image", async () => {
    const created = await service().create({
      name: "Read the clock chip",
      chipId: LC64,
      action: "read",
      source: "none",
    });
    expect(created.ok).toBe(true);
    const [view] = await service().list();
    expect(view).toMatchObject({
      profile: { name: "Read the clock chip", chipId: LC64, action: "read" },
      image: "none",
    });
    expect(view?.problem).toBeUndefined();
  });

  it("creates write and verify profiles from a picked file; no force is ever stored", async () => {
    const path = await file("clock.bin");
    picks.open.push(path, path);
    const w = await service().create({
      name: "Write",
      chipId: LC64,
      action: "write",
      source: "pick",
    });
    const v = await service().create({
      name: "Verify",
      chipId: LC64,
      action: "verify",
      source: "pick",
    });
    expect([w.ok, v.ok]).toEqual([true, true]);
    const views = await service().list();
    expect(views.map((x) => [x.profile.name, x.image])).toEqual([
      ["Verify", "ok"],
      ["Write", "ok"],
    ]);
    const text = await readFile(join(profilesDir, `${w.ok ? w.id : ""}.json`), "utf8");
    expect(JSON.parse(text).force).toBeUndefined();
    expect(parseProfile(text).image).toMatchObject({ path, size: 8192 });
  });

  it("creates a profile from the editor buffer through the save dialog", async () => {
    const target = join(root, "from-buffer.bin");
    picks.save.push(target);
    const created = await service().create({
      name: "From buffer",
      chipId: LC64,
      action: "write",
      source: "buffer",
      data: image,
      suggestedName: "24LC64.bin",
    });
    expect(created.ok).toBe(true);
    expect(picks.suggested).toEqual(["24LC64.bin"]);
    expect([...(await readFile(target))]).toEqual([...image]);
    expect((await service().list())[0]?.image).toBe("ok");
  });

  it.each([
    ["an unknown chip", { chipId: "Nobody/NOCHIP" }, "UNKNOWN_CHIP"],
    [
      "a listed-only chip (even to read)",
      { chipId: listed.id, action: "read", source: "none" },
      "UNSUPPORTED_CHIP",
    ],
    ["an empty name", { name: "   " }, "INVALID_REQUEST"],
    ["an 81-character name", { name: "x".repeat(81) }, "INVALID_REQUEST"],
    ["a write profile without an image", { source: "none" }, "INVALID_REQUEST"],
    ["an unknown action", { action: "erase" }, "INVALID_REQUEST"],
  ])("refuses %s and stores nothing", async (_label, patch, code) => {
    picks.open.push(await file("clock.bin"));
    const result = await service().create({
      name: "x",
      chipId: LC64,
      action: "write",
      source: "pick",
      ...patch,
    } as never);
    expect(result).toMatchObject({ ok: false, code });
    expect(await stored()).toEqual([]);
  });

  it("answers a file that cannot be read or is too large with a message instead of failing", async () => {
    picks.open.push(root); // a folder, not a file
    expect(
      await service().create({ name: "x", chipId: LC64, action: "write", source: "pick" }),
    ).toMatchObject({ ok: false, code: "FILE_UNREADABLE" });
    picks.open.push(await file("big.bin", new Uint8Array(100)));
    expect(
      await service(50).create({ name: "x", chipId: LC64, action: "write", source: "pick" }),
    ).toMatchObject({ ok: false, code: "IMAGE_TOO_LARGE" });
    expect(await stored()).toEqual([]);
  });

  it("refuses an image of the wrong size, and a cancelled dialog", async () => {
    picks.open.push(await file("small.bin", new Uint8Array(100)));
    expect(
      await service().create({ name: "x", chipId: LC64, action: "write", source: "pick" }),
    ).toMatchObject({ ok: false, code: "SIZE_MISMATCH" });
    expect(
      await service().create({ name: "x", chipId: LC64, action: "write", source: "pick" }),
    ).toMatchObject({ ok: false, code: "CANCELLED" });
    expect(await stored()).toEqual([]);
  });

  it("checks the size of the buffer before it opens the save dialog", async () => {
    picks.save.push(join(root, "never.bin"));
    expect(
      await service().create({
        name: "x",
        chipId: LC64,
        action: "write",
        source: "buffer",
        data: new Uint8Array(100),
      }),
    ).toMatchObject({ ok: false, code: "SIZE_MISMATCH" });
    expect(picks.suggested).toEqual([]);
    await expect(readFile(join(root, "never.bin"))).rejects.toThrow();
  });
});

describe("ProfileService: list, load, repair", () => {
  async function created(
    name = "Write",
    fileName = "clock.bin",
  ): Promise<{ id: string; path: string }> {
    const path = await file(fileName);
    picks.open.push(path);
    const result = await service().create({ name, chipId: LC64, action: "write", source: "pick" });
    if (!result.ok) throw new Error(result.message);
    return { id: result.id, path };
  }

  it("ignores garbage files and reports the state of each image", async () => {
    const fine = await created("A fine", "other.bin");
    const changed = await created("B changed", "clock.bin");
    await writeFile(
      changed.path,
      Uint8Array.from(image, (b) => b ^ 1),
    );
    await mkdir(profilesDir, { recursive: true });
    await writeFile(join(profilesDir, "notes.txt"), "hi");
    await writeFile(join(profilesDir, "not-a-uuid.json"), "{}");
    await writeFile(join(profilesDir, `${crypto.randomUUID()}.json`), "{nope");
    const evil = JSON.stringify({
      schema: "t48-profile/1",
      name: "evil",
      chipId: LC64,
      action: "read",
      force: true,
    });
    await writeFile(join(profilesDir, `${crypto.randomUUID()}.json`), evil);
    const states = (views: Awaited<ReturnType<ProfileService["list"]>>) =>
      views.map((v) => [v.id, v.image]);
    expect(states(await service().list())).toEqual([
      [fine.id, "ok"],
      [changed.id, "changed"],
    ]);
    await rm(changed.path);
    expect(states(await service().list())).toEqual([
      [fine.id, "ok"],
      [changed.id, "missing"],
    ]);
  });

  it("load returns the data for ok and changed images, not for a missing one", async () => {
    const { id, path } = await created();
    const ok = await service().load(id);
    expect(ok?.view.image).toBe("ok");
    expect([...(ok?.data ?? [])]).toEqual([...image]);
    const next = Uint8Array.from(image, (b) => b ^ 0xff);
    await writeFile(path, next);
    const changed = await service().load(id);
    expect(changed?.view.image).toBe("changed");
    expect([...(changed?.data ?? [])]).toEqual([...next]);
    await rm(path);
    const gone = await service().load(id);
    expect(gone?.view.image).toBe("missing");
    expect(gone?.data).toBeUndefined();
  });

  it("reports a changed image that no longer fits the chip as a problem", async () => {
    const { id, path } = await created();
    await writeFile(path, new Uint8Array(100));
    const loaded = await service().load(id);
    expect(loaded?.view).toMatchObject({ image: "changed", problem: { code: "SIZE_MISMATCH" } });
  });

  it("a file that grew beyond the limit is reported, not read, and cannot be run", async () => {
    const { id, path } = await created();
    await writeFile(path, new Uint8Array(9000));
    const loaded = await service(8192).load(id);
    expect(loaded?.view).toMatchObject({ image: "toolarge", problem: { code: "IMAGE_TOO_LARGE" } });
    expect(loaded?.data).toBeUndefined();
  });

  it("accept adopts a changed image: the new hash is stored", async () => {
    const { id, path } = await created();
    const next = Uint8Array.from(image, (b) => b ^ 0x55);
    await writeFile(path, next);
    expect((await service().accept(id))?.image).toBe("ok");
    expect((await service().list())[0]?.image).toBe("ok");
    const text = await readFile(join(profilesDir, `${id}.json`), "utf8");
    expect(parseProfile(text).image?.size).toBe(8192);
  });

  it("relink points the profile to another file; cancelling changes nothing", async () => {
    const { id, path } = await created();
    await rm(path);
    expect((await service().relink(id))?.image).toBe("missing"); // dialog cancelled
    picks.open.push(await file("moved.bin"));
    const view = await service().relink(id);
    expect(view?.image).toBe("ok");
    expect(view?.profile.image?.path).toBe(join(root, "moved.bin"));
  });

  it("renames, removes and records the last run", async () => {
    const { id } = await created();
    expect((await service().rename(id, "  New name "))?.profile.name).toBe("New name");
    expect(await service().rename(id, "")).toBeNull();
    await service().markRun(id, true);
    expect((await service().list())[0]?.profile.lastRun).toEqual({
      at: "2026-12-20T10:00:00.000Z",
      ok: true,
    });
    await service().remove(id);
    expect(await stored()).toEqual([]);
  });

  it("accepts only UUIDs as ids: nothing outside the folder can be touched", async () => {
    expect(isProfileId(crypto.randomUUID())).toBe(true);
    for (const bad of ["../x", "a/b", "a\\b", "", "..", "x".repeat(36), 5, null]) {
      expect(isProfileId(bad)).toBe(false);
    }
    await writeFile(join(root, "x.json"), "keep");
    await service().remove("../x");
    expect(await readFile(join(root, "x.json"), "utf8")).toBe("keep");
    expect(await service().load("../x")).toBeNull();
    expect(await service().accept("../x")).toBeNull();
    expect(await service().rename("../x", "y")).toBeNull();
    await service().markRun("../x", true);
    expect(await readFile(join(root, "x.json"), "utf8")).toBe("keep");
  });
});
