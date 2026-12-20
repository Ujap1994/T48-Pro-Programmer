import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, SettingsStore, withRecent } from "../src/main/settings";

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "t48-settings-"));
  file = join(dir, "settings.json");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("SettingsStore", () => {
  it("starts with defaults when there is no file: update check on, language follows the system", async () => {
    const store = new SettingsStore(file);
    expect(await store.load()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toMatchObject({
      language: "auto",
      updateCheck: true,
      skippedVersions: [],
    });
  });

  it("persists changes and reloads them", async () => {
    const store = new SettingsStore(file);
    await store.load();
    await store.update({ language: "de", updateCheck: false });
    const again = await new SettingsStore(file).load();
    expect(again).toMatchObject({ language: "de", updateCheck: false });
    expect(JSON.parse(await readFile(file, "utf8")).language).toBe("de");
  });

  it("remembers a skipped version once", async () => {
    const store = new SettingsStore(file);
    await store.load();
    await store.skipVersion("0.2.0");
    await store.skipVersion("0.2.0");
    expect((await new SettingsStore(file).load()).skippedVersions).toEqual(["0.2.0"]);
  });

  it("survives a corrupted file and invalid values", async () => {
    await writeFile(file, "{ not json");
    expect(await new SettingsStore(file).load()).toEqual(DEFAULT_SETTINGS);
    await writeFile(
      file,
      JSON.stringify({
        language: "xx",
        updateCheck: "yes",
        skippedVersions: "0.2.0",
        backupDir: 5,
      }),
    );
    expect(await new SettingsStore(file).load()).toEqual(DEFAULT_SETTINGS);
  });

  it("stores the register display settings and ignores broken ones", async () => {
    const store = new SettingsStore(file);
    await store.load();
    expect(store.get().registerDisplay).toEqual({
      radix: 2,
      groupBits: 4,
      msbFirst: true,
      showNames: true,
      showReserved: true,
    });
    await store.update({
      registerDisplay: {
        radix: 16,
        groupBits: 8,
        msbFirst: false,
        showNames: false,
        showReserved: false,
      },
    });
    expect((await new SettingsStore(file).load()).registerDisplay).toEqual({
      radix: 16,
      groupBits: 8,
      msbFirst: false,
      showNames: false,
      showReserved: false,
    });
    await writeFile(
      file,
      JSON.stringify({ registerDisplay: { radix: 7, groupBits: 3, msbFirst: "yes" } }),
    );
    expect((await new SettingsStore(file).load()).registerDisplay).toEqual(
      DEFAULT_SETTINGS.registerDisplay,
    );
  });

  it("rejects invalid patches instead of storing them", async () => {
    const store = new SettingsStore(file);
    await store.load();
    await store.update({ language: "fr" as never });
    expect(store.get().language).toBe("auto");
  });

  it("keeps every change when several updates arrive at the same time", async () => {
    const store = new SettingsStore(file);
    await store.load();
    await Promise.all([
      store.update({ language: "de" }),
      store.update({ updateCheck: false }),
      store.update({ historyKeepReads: 7 }),
      store.update({ favoriteChips: ["A/B"] }),
    ]);
    expect(await new SettingsStore(file).load()).toMatchObject({
      language: "de",
      updateCheck: false,
      historyKeepReads: 7,
      favoriteChips: ["A/B"],
    });
  });

  it("defaults: keep 50 reads, no favourites, no recents", async () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      historyKeepReads: 50,
      favoriteChips: [],
      recentChips: [],
    });
  });

  it("sanitises history, favourite and recent values", async () => {
    const bad = (patch: Record<string, unknown>) =>
      writeFile(file, JSON.stringify(patch)).then(() => new SettingsStore(file).load());
    expect((await bad({ historyKeepReads: -1 })).historyKeepReads).toBe(50);
    expect((await bad({ historyKeepReads: 2.5 })).historyKeepReads).toBe(50);
    expect((await bad({ historyKeepReads: 1e9 })).historyKeepReads).toBe(50);
    expect((await bad({ historyKeepReads: "7" })).historyKeepReads).toBe(50);
    expect((await bad({ historyKeepReads: 0 })).historyKeepReads).toBe(0);
    expect((await bad({ historyKeepReads: 1000 })).historyKeepReads).toBe(1000);
    expect((await bad({ favoriteChips: "A/B" })).favoriteChips).toEqual([]);
    expect((await bad({ favoriteChips: ["A/B", 5] })).favoriteChips).toEqual([]);
    expect((await bad({ favoriteChips: ["A/B", "A/B", "C/D"] })).favoriteChips).toEqual([
      "A/B",
      "C/D",
    ]);
    expect((await bad({ favoriteChips: ["x".repeat(201)] })).favoriteChips).toEqual([]);
    const many = Array.from({ length: 300 }, (_, i) => `M/${i}`);
    expect((await bad({ favoriteChips: many })).favoriteChips).toHaveLength(200);
    expect((await bad({ recentChips: many })).recentChips).toHaveLength(12);
  });

  it("keeps favourites and recents across a reload", async () => {
    const store = new SettingsStore(file);
    await store.load();
    await store.update({ favoriteChips: ["MICROCHIP memory/24LC64"], recentChips: ["A/B", "C/D"] });
    const again = await new SettingsStore(file).load();
    expect(again.favoriteChips).toEqual(["MICROCHIP memory/24LC64"]);
    expect(again.recentChips).toEqual(["A/B", "C/D"]);
  });
});

describe("withRecent", () => {
  it("puts the chip first, drops its duplicate and keeps twelve", () => {
    expect(withRecent(["B", "A"], "A")).toEqual(["A", "B"]);
    expect(withRecent([], "A")).toEqual(["A"]);
    const full = Array.from({ length: 12 }, (_, i) => `C${i}`);
    const next = withRecent(full, "NEW");
    expect(next).toHaveLength(12);
    expect(next[0]).toBe("NEW");
    expect(next).not.toContain("C11");
  });
});
