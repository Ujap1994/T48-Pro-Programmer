import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, SettingsStore } from "../src/main/settings";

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
});
