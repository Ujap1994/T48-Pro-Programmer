import type { ChipEntry } from "../chips/types";

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** `YYYYMMDD-HHMMSS` in local time. */
export function timeStamp(now: Date): string {
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

/**
 * `<chip>_<YYYYMMDD-HHMMSS>[<suffix>][_n].bin` in local time, with file-system-safe characters
 * only (no separators, no `..`).
 */
export function dumpFileName(chip: ChipEntry, now: Date, attempt = 1, suffix = ""): string {
  const name = chip.name
    .replace(/@/g, "_")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[._-]+/, "_");
  return `${name}_${timeStamp(now)}${suffix}${attempt > 1 ? `_${attempt}` : ""}.bin`;
}
