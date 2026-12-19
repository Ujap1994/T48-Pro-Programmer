import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChipEntry } from "../chips/types";

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** `<chip>_<YYYYMMDD-HHMMSS>[_n].bin` in local time, with file-system-safe characters only. */
export function backupFileName(chip: ChipEntry, now: Date, attempt = 1): string {
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const name = chip.name.replace(/@/g, "_").replace(/[^A-Za-z0-9._-]/g, "_");
  return `${name}_${stamp}${attempt > 1 ? `_${attempt}` : ""}.bin`;
}

export interface SavedBackup {
  path: string;
  fileName: string;
}

/** Stores a dump in `dir` (created when missing). Never overwrites an existing file. */
export async function saveBackup(
  dir: string,
  chip: ChipEntry,
  data: Uint8Array,
  now: Date,
): Promise<SavedBackup> {
  await mkdir(dir, { recursive: true });
  for (let attempt = 1; ; attempt++) {
    const fileName = backupFileName(chip, now, attempt);
    const path = join(dir, fileName);
    try {
      await writeFile(path, data, { flag: "wx" });
      return { path, fileName };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}
