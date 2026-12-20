import { copyFile, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isProfileId } from "./profiles";

/** Written into the new folder once the old one has been looked at, so it is only ever migrated once. */
const MARKER = ".migrated-from-legacy-folder";

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * The app's data folder used to be named after the npm package (`…/@t48/app`). It now carries the product name.
 * On the first start of a version with the new name, `settings.json` and the profile files are copied over.
 * Nothing is overwritten, nothing is deleted from the old folder, and Chromium's own files are not touched
 * (history and backups live in Documents and are not affected). Returns the copied files, relative to the folder.
 */
export async function migrateLegacyUserData(legacyDir: string, newDir: string): Promise<string[]> {
  if (resolve(legacyDir) === resolve(newDir)) return [];
  if (!(await exists(legacyDir))) return [];
  if (await exists(join(newDir, MARKER))) return [];
  const copied: string[] = [];
  try {
    await mkdir(newDir, { recursive: true });
    const settings = join(legacyDir, "settings.json");
    if ((await isFile(settings)) && !(await exists(join(newDir, "settings.json")))) {
      await copyFile(settings, join(newDir, "settings.json"));
      copied.push("settings.json");
    }
    const profiles = join(legacyDir, "profiles");
    let names: string[] = [];
    try {
      names = await readdir(profiles);
    } catch {
      // no profiles
    }
    for (const name of names) {
      const id = name.endsWith(".json") ? name.slice(0, -".json".length) : "";
      if (!isProfileId(id) || !(await isFile(join(profiles, name)))) continue;
      if (await exists(join(newDir, "profiles", name))) continue;
      await mkdir(join(newDir, "profiles"), { recursive: true });
      await copyFile(join(profiles, name), join(newDir, "profiles", name));
      copied.push(`profiles/${name}`);
    }
    await writeFile(join(newDir, MARKER), `${new Date().toISOString()}\n`);
  } catch {
    // Best effort: a failed copy must never stop the app from starting.
  }
  return copied;
}
