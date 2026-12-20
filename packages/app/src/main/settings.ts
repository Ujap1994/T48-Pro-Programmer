import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { DEFAULT_DISPLAY } from "@t48/core/tools";
import type { AppSettings, RegisterDisplay } from "../shared/api";

export const DEFAULT_SETTINGS: AppSettings = {
  language: "auto",
  updateCheck: true,
  skippedVersions: [],
  lastUpdateCheck: null,
  backupDir: null,
  registerDisplay: { ...DEFAULT_DISPLAY },
  historyKeepReads: 50,
  favoriteChips: [],
  recentChips: [],
};

const MAX_FAVORITES = 200;
export const MAX_RECENTS = 12;
const MAX_KEEP_READS = 1000;
const MAX_CHIP_ID = 200;

/** A list of chip ids: all strings of sane length, no duplicates, at most `max` entries. */
function chipList(raw: unknown, max: number, base: string[]): string[] {
  if (!Array.isArray(raw)) return [...base];
  if (!raw.every((v) => typeof v === "string" && v.length > 0 && v.length <= MAX_CHIP_ID))
    return [...base];
  return [...new Set(raw as string[])].slice(0, max);
}

/** The chip becomes the most recent one; the list keeps the newest {@link MAX_RECENTS}. */
export function withRecent(list: readonly string[], id: string): string[] {
  return [id, ...list.filter((entry) => entry !== id)].slice(0, MAX_RECENTS);
}

function sanitizeDisplay(raw: unknown, base: RegisterDisplay): RegisterDisplay {
  const r = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const radix = r.radix === 2 || r.radix === 10 || r.radix === 16 ? r.radix : undefined;
  const group = r.groupBits === 4 || r.groupBits === 8 ? r.groupBits : undefined;
  const flag = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);
  if (
    radix === undefined ||
    group === undefined ||
    [r.msbFirst, r.showNames, r.showReserved].some((v) => flag(v) === undefined)
  ) {
    return { ...base };
  }
  return {
    radix,
    groupBits: group,
    msbFirst: r.msbFirst as boolean,
    showNames: r.showNames as boolean,
    showReserved: r.showReserved as boolean,
  };
}

/** Keeps only valid values; anything else falls back to the default. */
function sanitize(raw: unknown, base: AppSettings): AppSettings {
  const r = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    language:
      r.language === "en" || r.language === "de" || r.language === "auto"
        ? r.language
        : base.language,
    updateCheck: typeof r.updateCheck === "boolean" ? r.updateCheck : base.updateCheck,
    skippedVersions:
      Array.isArray(r.skippedVersions) && r.skippedVersions.every((v) => typeof v === "string")
        ? [...new Set(r.skippedVersions as string[])]
        : base.skippedVersions,
    lastUpdateCheck:
      typeof r.lastUpdateCheck === "number" ? r.lastUpdateCheck : base.lastUpdateCheck,
    backupDir: typeof r.backupDir === "string" ? r.backupDir : base.backupDir,
    registerDisplay: sanitizeDisplay(r.registerDisplay, base.registerDisplay),
    historyKeepReads:
      typeof r.historyKeepReads === "number" &&
      Number.isInteger(r.historyKeepReads) &&
      r.historyKeepReads >= 0 &&
      r.historyKeepReads <= MAX_KEEP_READS
        ? r.historyKeepReads
        : base.historyKeepReads,
    favoriteChips: chipList(r.favoriteChips, MAX_FAVORITES, base.favoriteChips),
    recentChips: chipList(r.recentChips, MAX_RECENTS, base.recentChips),
  };
}

/** Settings in one small JSON file; writes are atomic (temp file + rename). */
export class SettingsStore {
  private current: AppSettings = { ...DEFAULT_SETTINGS };

  constructor(private readonly file: string) {}

  async load(): Promise<AppSettings> {
    try {
      this.current = sanitize(JSON.parse(await readFile(this.file, "utf8")), DEFAULT_SETTINGS);
    } catch {
      this.current = { ...DEFAULT_SETTINGS };
    }
    return this.get();
  }

  get(): AppSettings {
    return {
      ...this.current,
      skippedVersions: [...this.current.skippedVersions],
      favoriteChips: [...this.current.favoriteChips],
      recentChips: [...this.current.recentChips],
    };
  }

  async update(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.current = sanitize({ ...this.current, ...patch }, this.current);
    await this.save();
    return this.get();
  }

  async skipVersion(version: string): Promise<void> {
    await this.update({ skippedVersions: [...this.current.skippedVersions, version] });
  }

  /** Saves one after the other, always the latest state, so overlapping updates cannot collide. */
  private saving: Promise<void> = Promise.resolve();

  private save(): Promise<void> {
    const run = this.saving.then(
      () => this.write(),
      () => this.write(),
    );
    this.saving = run.catch(() => undefined);
    return run;
  }

  private async write(): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    await writeFile(temp, JSON.stringify(this.current, null, 2));
    await rename(temp, this.file);
  }
}
