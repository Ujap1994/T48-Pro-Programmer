import { readFile } from "node:fs/promises";

/** The command line was used wrongly (missing option, unknown name, unreadable file). */
export class UsageError extends Error {}

export async function readInput(path: string | undefined): Promise<Uint8Array> {
  if (!path) throw new UsageError("Missing --in FILE.");
  return readFileOrFail(path);
}

export async function readFileOrFail(path: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path));
  } catch {
    throw new UsageError(`Cannot read the file "${path}".`);
  }
}
