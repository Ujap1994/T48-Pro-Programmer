import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrateLegacyUserData } from "../src/main/migrate";

let root: string;
let legacy: string;
let current: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "t48-migrate-"));
  legacy = join(root, "@t48", "app");
  current = join(root, "T48 Pro Programmer");
  await mkdir(join(legacy, "profiles"), { recursive: true });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const id = "11111111-2222-4333-8444-555555555555";

describe("migrateLegacyUserData", () => {
  it("copies the settings and the profiles to the new folder and leaves the old one untouched", async () => {
    await writeFile(join(legacy, "settings.json"), '{"language":"de"}');
    await writeFile(join(legacy, "profiles", `${id}.json`), '{"name":"x"}');
    await writeFile(join(legacy, "Local State"), "chromium"); // not ours: never copied

    const copied = await migrateLegacyUserData(legacy, current);

    expect(copied.sort()).toEqual([`profiles/${id}.json`, "settings.json"]);
    expect(await readFile(join(current, "settings.json"), "utf8")).toBe('{"language":"de"}');
    expect(await readFile(join(current, "profiles", `${id}.json`), "utf8")).toBe('{"name":"x"}');
    expect(await readdir(current)).not.toContain("Local State");
    expect(await readFile(join(legacy, "settings.json"), "utf8")).toBe('{"language":"de"}');
    expect(await readdir(join(legacy, "profiles"))).toEqual([`${id}.json`]);
  });

  it("never overwrites what the new folder already has", async () => {
    await writeFile(join(legacy, "settings.json"), '{"language":"de"}');
    await writeFile(join(legacy, "profiles", `${id}.json`), '{"name":"old"}');
    await mkdir(join(current, "profiles"), { recursive: true });
    await writeFile(join(current, "settings.json"), '{"language":"en"}');
    await writeFile(join(current, "profiles", `${id}.json`), '{"name":"new"}');

    expect(await migrateLegacyUserData(legacy, current)).toEqual([]);
    expect(await readFile(join(current, "settings.json"), "utf8")).toBe('{"language":"en"}');
    expect(await readFile(join(current, "profiles", `${id}.json`), "utf8")).toBe('{"name":"new"}');
  });

  it("does it only once: a second run copies nothing, even after the user deleted a profile", async () => {
    await writeFile(join(legacy, "settings.json"), "{}");
    await writeFile(join(legacy, "profiles", `${id}.json`), "{}");
    await migrateLegacyUserData(legacy, current);
    await rm(join(current, "profiles", `${id}.json`));
    expect(await migrateLegacyUserData(legacy, current)).toEqual([]);
    expect(await readdir(join(current, "profiles"))).toEqual([]);
  });

  it("does nothing without an old folder or when both folders are the same", async () => {
    expect(await migrateLegacyUserData(join(root, "nope"), current)).toEqual([]);
    await writeFile(join(legacy, "settings.json"), "{}");
    expect(await migrateLegacyUserData(legacy, legacy)).toEqual([]);
  });

  it("copies only profile files with a valid id and survives odd entries", async () => {
    await mkdir(join(legacy, "settings.json.d"));
    await writeFile(join(legacy, "profiles", "notes.txt"), "x");
    await writeFile(join(legacy, "profiles", "../escape.json".replace("../", "")), "x");
    await writeFile(join(legacy, "profiles", `${id}.json`), "{}");
    await mkdir(join(legacy, "profiles", `${id.replace("1", "2")}.json`)); // a folder named like a profile

    const copied = await migrateLegacyUserData(legacy, current);
    expect(copied).toEqual([`profiles/${id}.json`]);
  });
});
