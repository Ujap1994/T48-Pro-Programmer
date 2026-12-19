import { readFileSync } from "node:fs";
import type { ChipsFile } from "./database";

/** Reads `data/chips.json` (or any file in that format). Node/Electron main only. */
export function readChipsFile(path: string): ChipsFile {
  const file = JSON.parse(readFileSync(path, "utf8")) as ChipsFile;
  if (file.format !== "t48-chips/1") {
    throw new Error(`Unsupported chip database format: ${String(file.format)}`);
  }
  return file;
}
