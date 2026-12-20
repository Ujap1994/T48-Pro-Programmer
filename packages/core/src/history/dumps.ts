import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ChipEntry } from "../chips/types";
import { hash } from "../tools/checksum";
import { dumpFileName } from "./names";

/** Schema tag of the small JSON file stored next to every dump. */
export const DUMP_SCHEMA = "t48-dump/1";

export type DumpKind = "read" | "backup";

export interface DumpRecord {
  /** The file name without `.bin`; unique within the folder. */
  id: string;
  fileName: string;
  kind: DumpKind;
  /** `null` for old backups that have no sidecar. */
  chipId: string | null;
  chipName: string;
  /** ISO 8601, UTC. */
  createdAt: string;
  size: number;
  sha256: string | null;
  note: string;
  /** The sidecar exists but the data file is gone. */
  missing: boolean;
}

export class DumpNotFoundError extends Error {
  constructor(id: string) {
    super(`No dump "${id}" in the history.`);
    this.name = "DumpNotFoundError";
  }
}

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
const MAX_NOTE = 500;
const ORPHAN_PATTERN = /^(.+)_(\d{8})-(\d{6})(_read)?(?:_(\d+))?\.bin$/;

/** Ids are plain file names: no separators, no `..`, no drive letters. */
export function isDumpId(id: unknown): id is string {
  return typeof id === "string" && ID_PATTERN.test(id) && !id.includes("..");
}

function assertId(id: unknown): asserts id is string {
  if (!isDumpId(id)) throw new Error("Invalid dump id.");
}

interface Sidecar {
  kind: DumpKind;
  chipId: string | null;
  chipName: string;
  createdAt: string;
  size: number;
  sha256: string | null;
  note: string;
}

/** Reads one field after the other; anything unexpected makes the whole sidecar invalid. */
function parseSidecar(text: string): Sidecar | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (r.schema !== DUMP_SCHEMA) return undefined;
  if (r.kind !== "read" && r.kind !== "backup") return undefined;
  if (r.chipId !== null && (typeof r.chipId !== "string" || r.chipId.length > 200))
    return undefined;
  if (typeof r.chipName !== "string" || r.chipName.length === 0 || r.chipName.length > 200)
    return undefined;
  if (typeof r.createdAt !== "string" || Number.isNaN(Date.parse(r.createdAt))) return undefined;
  if (typeof r.size !== "number" || !Number.isSafeInteger(r.size) || r.size < 0) return undefined;
  if (r.sha256 !== null && (typeof r.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(r.sha256)))
    return undefined;
  const note = typeof r.note === "string" ? r.note.slice(0, MAX_NOTE) : "";
  return {
    kind: r.kind,
    chipId: r.chipId,
    chipName: r.chipName,
    createdAt: new Date(r.createdAt).toISOString(),
    size: r.size,
    sha256: r.sha256,
    note,
  };
}

async function fileSize(path: string): Promise<number | undefined> {
  try {
    const info = await stat(path);
    return info.isFile() ? info.size : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Every dump (reads and automatic pre-write backups) of one folder.
 *
 * There is no shared index: each dump is `<id>.bin` plus a small `<id>.json` sidecar. Writers
 * touch different files, a crash leaves at worst a dump without metadata (still listed, from its
 * file name), and the sidecar never names a path, so a tampered sidecar cannot point elsewhere.
 */
export class DumpHistory {
  private static readonly instances = new Map<string, DumpHistory>();

  /**
   * One instance per folder: the lock that serialises changes is per instance, so everything in
   * this process that works on the same folder should go through the same one.
   */
  static shared(dir: string): DumpHistory {
    const key = resolve(dir);
    let history = DumpHistory.instances.get(key);
    if (!history) {
      history = new DumpHistory(dir);
      DumpHistory.instances.set(key, history);
    }
    return history;
  }

  private tail: Promise<unknown> = Promise.resolve();

  constructor(readonly dir: string) {}

  /** Operations that change the folder run one after the other (inside this process). */
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.tail.then(work, work);
    this.tail = run.catch(() => undefined);
    return run;
  }

  path(id: string): string {
    assertId(id);
    return join(this.dir, `${id}.bin`);
  }

  private sidecarPath(id: string): string {
    assertId(id);
    return join(this.dir, `${id}.json`);
  }

  add(input: {
    chip: ChipEntry;
    kind: DumpKind;
    data: Uint8Array;
    now?: Date;
    note?: string;
  }): Promise<{ record: DumpRecord; duplicate: boolean }> {
    return this.serial(async () => {
      const { chip, kind, data } = input;
      const now = input.now ?? new Date();
      const sha256 = hash("sha256", data);
      if (kind === "read") {
        // Reading the same chip again, unchanged, is not worth another file.
        const newest = (await this.list()).find((r) => r.chipId === chip.id && !r.missing);
        if (newest && newest.sha256 === sha256 && newest.size === data.length) {
          return { record: newest, duplicate: true };
        }
      }
      await mkdir(this.dir, { recursive: true });
      const suffix = kind === "read" ? "_read" : "";
      for (let attempt = 1; ; attempt++) {
        const fileName = dumpFileName(chip, now, attempt, suffix);
        try {
          await writeFile(join(this.dir, fileName), data, { flag: "wx" });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
          throw error;
        }
        const id = fileName.slice(0, -".bin".length);
        const side: Sidecar = {
          kind,
          chipId: chip.id,
          chipName: chip.name.replace(/@/g, "_"),
          createdAt: now.toISOString(),
          size: data.length,
          sha256,
          note: (input.note ?? "").trim().slice(0, MAX_NOTE),
        };
        // The dump itself is what matters; metadata that cannot be saved must not fail it.
        await this.writeSidecar(id, side).catch(() => undefined);
        return { record: toRecord(id, side, false, data.length), duplicate: false };
      }
    });
  }

  private async writeSidecar(id: string, side: Sidecar): Promise<void> {
    const file = this.sidecarPath(id);
    const temp = `${file}.tmp`;
    const body = JSON.stringify({ schema: DUMP_SCHEMA, ...side }, null, 2);
    await writeFile(temp, body);
    try {
      await rename(temp, file);
    } catch (error) {
      await unlink(temp).catch(() => undefined);
      throw error;
    }
  }

  /** All dumps, newest first. A folder that does not exist yet is an empty history. */
  async list(): Promise<DumpRecord[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    const records: DumpRecord[] = [];
    const withSidecar = new Set<string>();
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -".json".length);
      if (!isDumpId(id)) continue;
      let side: Sidecar | undefined;
      try {
        side = parseSidecar(await readFile(join(this.dir, name), "utf8"));
      } catch {
        continue; // unreadable (for example a folder with that name)
      }
      if (!side) continue;
      withSidecar.add(id);
      const size = await fileSize(join(this.dir, `${id}.bin`));
      records.push(toRecord(id, side, size === undefined, size ?? side.size));
    }
    for (const name of names) {
      if (!name.endsWith(".bin")) continue;
      const id = name.slice(0, -".bin".length);
      if (!isDumpId(id) || withSidecar.has(id)) continue;
      const match = ORPHAN_PATTERN.exec(name);
      if (!match) continue;
      const size = await fileSize(join(this.dir, name));
      if (size === undefined) continue;
      const [, chipName, date, time, read] = match;
      records.push(
        toRecord(
          id,
          {
            kind: read ? "read" : "backup",
            chipId: null,
            chipName: chipName!,
            createdAt: stampToIso(date!, time!),
            size,
            sha256: null,
            note: "",
          },
          false,
          size,
        ),
      );
    }
    return records.sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    );
  }

  async read(id: string): Promise<Uint8Array> {
    const path = this.path(id);
    try {
      return new Uint8Array(await readFile(path));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new DumpNotFoundError(id);
      throw error;
    }
  }

  async setNote(id: string, note: string): Promise<DumpRecord> {
    assertId(id);
    return this.serial(async () => {
      const record = (await this.list()).find((r) => r.id === id);
      if (!record) throw new DumpNotFoundError(id);
      const side: Sidecar = {
        kind: record.kind,
        chipId: record.chipId,
        chipName: record.chipName,
        createdAt: record.createdAt,
        size: record.size,
        sha256: record.sha256,
        note: note.trim().slice(0, MAX_NOTE),
      };
      await this.writeSidecar(id, side);
      return toRecord(id, side, record.missing, record.size);
    });
  }

  async remove(id: string): Promise<void> {
    assertId(id);
    return this.serial(async () => {
      for (const file of [this.path(id), this.sidecarPath(id)]) {
        await unlink(file).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        });
      }
    });
  }

  /**
   * Deletes old reads: of the reads without a note, the newest `keepReads` stay as long as they
   * fit into `maxReadBytes` together. Backups and noted dumps are never touched.
   * Returns the removed ids, oldest last.
   */
  prune(policy: { keepReads: number; maxReadBytes: number }): Promise<string[]> {
    return this.serial(async () => {
      const reads = (await this.list()).filter(
        (r) => r.kind === "read" && r.note === "" && !r.missing,
      );
      const removed: string[] = [];
      let kept = 0;
      let bytes = 0;
      const doomed: DumpRecord[] = [];
      for (const record of reads) {
        if (kept < policy.keepReads && bytes + record.size <= policy.maxReadBytes) {
          kept++;
          bytes += record.size;
        } else {
          doomed.push(record);
        }
      }
      for (const record of doomed) {
        for (const file of [this.path(record.id), this.sidecarPath(record.id)]) {
          await unlink(file).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") throw error;
          });
        }
        removed.push(record.id);
      }
      return removed;
    });
  }
}

function toRecord(id: string, side: Sidecar, missing: boolean, size: number): DumpRecord {
  return {
    id,
    fileName: `${id}.bin`,
    kind: side.kind,
    chipId: side.chipId,
    chipName: side.chipName,
    createdAt: side.createdAt,
    size,
    sha256: side.sha256,
    note: side.note,
    missing,
  };
}

function stampToIso(date: string, time: string): string {
  const n = (text: string): number => Number(text);
  return new Date(
    n(date.slice(0, 4)),
    n(date.slice(4, 6)) - 1,
    n(date.slice(6, 8)),
    n(time.slice(0, 2)),
    n(time.slice(2, 4)),
    n(time.slice(4, 6)),
  ).toISOString();
}
