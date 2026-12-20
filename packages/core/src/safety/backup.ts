import { join } from "node:path";
import type { ChipEntry } from "../chips/types";
import { DumpHistory } from "../history/dumps";
import { dumpFileName } from "../history/names";

/** `<chip>_<YYYYMMDD-HHMMSS>[_n].bin` in local time, with file-system-safe characters only. */
export function backupFileName(chip: ChipEntry, now: Date, attempt = 1): string {
  return dumpFileName(chip, now, attempt);
}

export interface SavedBackup {
  path: string;
  fileName: string;
  /** The history id (file name without `.bin`). */
  id: string;
}

/**
 * Stores a dump in `dir` (created when missing) together with its metadata sidecar. Never
 * overwrites an existing file.
 */
export async function saveBackup(
  dir: string,
  chip: ChipEntry,
  data: Uint8Array,
  now: Date,
): Promise<SavedBackup> {
  const { record } = await DumpHistory.shared(dir).add({ chip, kind: "backup", data, now });
  return { path: join(dir, record.fileName), fileName: record.fileName, id: record.id };
}
