/** Types shared by the main process, the preload script and the renderer. */
import type { ChipEntry, ChipFilter, DeviceInfo, JobPhase, PreflightReport } from "@t48/core";

export type { ChipEntry, ChipFilter, DeviceInfo, JobPhase, PreflightReport };

export interface UpdateInfo {
  version: string;
  notes: string;
  url: string;
}

export interface DeviceState {
  connected: boolean;
  info?: DeviceInfo;
  error?: { code: string; message: string };
}

export type JobSpec =
  | { kind: "read"; chipId: string }
  | { kind: "write"; chipId: string; data: Uint8Array; force?: boolean }
  | { kind: "verify"; chipId: string; data: Uint8Array };

export interface JobFailure {
  code: string;
  message: string;
  extra?: Record<string, unknown>;
}

export type JobResult =
  | { kind: "read"; data: Uint8Array }
  | {
      kind: "write";
      backupFileName: string;
      backupPath: string;
      verified: true;
      preflight: PreflightReport;
    }
  | { kind: "verify"; ok: true }
  | { kind: "verify"; ok: false; firstMismatch: number; expected?: number; actual?: number };

export type JobEvent =
  | { type: "started"; kind: JobSpec["kind"]; chipId: string }
  | { type: "phase"; phase: JobPhase }
  | { type: "progress"; done: number; total: number };

export type JobOutcome = { ok: true; result: JobResult } | { ok: false; failure: JobFailure };

export interface RegisterDisplay {
  radix: 2 | 10 | 16;
  groupBits: 4 | 8;
  msbFirst: boolean;
  showNames: boolean;
  showReserved: boolean;
}

export interface AppSettings {
  language: "auto" | "en" | "de";
  updateCheck: boolean;
  skippedVersions: string[];
  lastUpdateCheck: number | null;
  /** Folder for automatic backups; `null` = the app's default folder. */
  backupDir: string | null;
  /** How the Registers tab shows values and fields. */
  registerDisplay: RegisterDisplay;
  /** How many un-noted read dumps the history keeps (0 = reads are not saved). */
  historyKeepReads: number;
  /** Starred chips (ids). */
  favoriteChips: string[];
  /** Chips a job was started for, newest first. */
  recentChips: string[];
}

/** What the renderer can call (exposed as `window.t48` by the preload script). */
export interface T48Api {
  device: {
    status(): Promise<DeviceState>;
  };
  chips: {
    search(query: string, filter?: ChipFilter): Promise<{ total: number; chips: ChipEntry[] }>;
    facets(): Promise<{ manufacturers: string[]; packages: string[] }>;
    /** The chips with these ids, in this order; unknown ids are left out. */
    byIds(ids: string[]): Promise<ChipEntry[]>;
  };
  job: {
    run(spec: JobSpec): Promise<JobOutcome>;
    cancel(): Promise<void>;
    onEvent(callback: (event: JobEvent) => void): () => void;
  };
  files: {
    open(): Promise<{ name: string; data: Uint8Array } | null>;
    save(suggestedName: string, data: Uint8Array): Promise<string | null>;
  };
  settings: {
    get(): Promise<AppSettings>;
    set(patch: Partial<AppSettings>): Promise<AppSettings>;
  };
  update: {
    check(): Promise<UpdateInfo | null>;
    skip(version: string): Promise<void>;
    openDownload(url: string): Promise<void>;
    onAvailable(callback: (info: UpdateInfo) => void): () => void;
  };
  app: {
    info(): Promise<{
      version: string;
      simulator: boolean;
      locale: string;
      platform: string;
      backupDir: string;
    }>;
  };
}
