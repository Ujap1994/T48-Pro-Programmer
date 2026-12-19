import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { AppSettings } from "../shared/api";

export const DEFAULT_SETTINGS: AppSettings = {
  language: "auto",
  updateCheck: true,
  skippedVersions: [],
  lastUpdateCheck: null,
  backupDir: null,
};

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
    return { ...this.current, skippedVersions: [...this.current.skippedVersions] };
  }

  async update(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.current = sanitize({ ...this.current, ...patch }, this.current);
    await this.save();
    return this.get();
  }

  async skipVersion(version: string): Promise<void> {
    await this.update({ skippedVersions: [...this.current.skippedVersions, version] });
  }

  private async save(): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    await writeFile(temp, JSON.stringify(this.current, null, 2));
    await rename(temp, this.file);
  }
}
