/** Types shared by the main process, the preload script and the renderer. */
import type {
  ChipEntry,
  ChipFilter,
  DeviceInfo,
  DumpRecord,
  JobPhase,
  PinClass,
  PreflightReport,
  Profile,
  ProfileAction,
  Rails,
  SelfTestReport,
} from "@t48/core";

export type {
  ChipEntry,
  ChipFilter,
  DeviceInfo,
  DumpRecord,
  JobPhase,
  PinClass,
  PreflightReport,
  Profile,
  ProfileAction,
  Rails,
  SelfTestReport,
};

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
  | { kind: "read"; chipId: string; ignoreChipId?: boolean }
  | { kind: "write"; chipId: string; data: Uint8Array; force?: boolean }
  | { kind: "verify"; chipId: string; data: Uint8Array };

export interface JobFailure {
  code: string;
  message: string;
  extra?: Record<string, unknown>;
}

export type JobResult =
  | {
      kind: "read";
      data: Uint8Array;
      /** The read was kept in the history (`duplicate`: the newest dump of this chip is identical). */
      saved?: { id: string; duplicate: boolean };
      /** The read could not be kept in the history; the data above is still valid. */
      saveError?: string;
    }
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

/** Pull resistors for the pin monitor: none (the start state), up or down. */
export type PullMode = "none" | "up" | "down";

export type DiagEvent =
  | {
      type: "sample";
      /** Level of every pin (index 0 = pin 1; 56 entries). */
      pins: boolean[];
      overcurrent: boolean;
      /** Only on about every fifth sample. */
      rails?: Rails;
      at: number;
    }
  | { type: "selftest-progress"; done: number; total: number }
  | { type: "ended"; reason: "stopped" | "error"; message?: string };

export type DiagStartOutcome = { ok: true; info: DeviceInfo } | { ok: false; failure: JobFailure };
export type ScanOutcome =
  { ok: true; classes: PinClass[]; overcurrent: boolean } | { ok: false; failure: JobFailure };
export type SelfTestOutcome =
  { ok: true; report: SelfTestReport } | { ok: false; failure: JobFailure };

/** A stored profile as the profile tab shows it. */
export interface ProfileView {
  id: string;
  profile: Profile;
  /** The image file as it is now compared with what the profile was saved with. */
  image: "none" | "ok" | "changed" | "missing" | "toolarge";
  /** Why the profile cannot be run (unknown chip, listed-only chip, wrong size). */
  problem?: { code: string; message: string };
}

export interface ProfileCreateRequest {
  name: string;
  chipId: string;
  action: ProfileAction;
  /** `pick`: the main process opens a file dialog; `buffer`: it saves `data` through a save dialog. */
  source: "none" | "pick" | "buffer";
  data?: Uint8Array;
  suggestedName?: string;
}

export type ProfileCreateResult =
  { ok: true; id: string } | { ok: false; code: string; message: string };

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
  diagnostics: {
    /** Opens a live session (passive: pins and supply rails are only read). */
    start(request: { pulls: PullMode }): Promise<DiagStartOutcome>;
    stop(): Promise<void>;
    setPulls(request: { pulls: PullMode }): Promise<void>;
    /** Pull-down and pull-up sample of every pin; works with or without a live session. */
    scan(): Promise<ScanOutcome>;
    /** Drives voltages onto every pin: only with an empty socket, and only with `socketEmpty: true`. */
    selfTest(request: { socketEmpty: boolean }): Promise<SelfTestOutcome>;
    onEvent(callback: (event: DiagEvent) => void): () => void;
  };
  history: {
    list(): Promise<DumpRecord[]>;
    /** The bytes of a dump, or `null` when it is gone. */
    read(id: string): Promise<Uint8Array | null>;
    setNote(id: string, note: string): Promise<DumpRecord | null>;
    remove(id: string): Promise<boolean>;
    /** Shows the dump in the file manager. */
    reveal(id: string): Promise<void>;
  };
  profiles: {
    list(): Promise<ProfileView[]>;
    create(request: ProfileCreateRequest): Promise<ProfileCreateResult>;
    /** The profile and, when the image exists, its bytes (also when the file changed). */
    load(id: string): Promise<{ view: ProfileView; data?: Uint8Array } | null>;
    /** Adopt the changed image file: the profile's checksum is updated. */
    accept(id: string): Promise<ProfileView | null>;
    /** Choose another file for the image. */
    relink(id: string): Promise<ProfileView | null>;
    rename(id: string, name: string): Promise<ProfileView | null>;
    remove(id: string): Promise<void>;
    markRun(id: string, ok: boolean): Promise<void>;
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
      /** Where the profile files (`*.json`) are stored; `t48 job` can run them. */
      profilesDir: string;
    }>;
  };
}
