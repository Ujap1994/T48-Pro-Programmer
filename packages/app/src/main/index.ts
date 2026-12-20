import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { BrowserWindow, Menu, app, dialog, ipcMain, session, shell } from "electron";
import {
  DumpHistory,
  SimulatorTransport,
  UsbTransport,
  createChipDatabase,
  type ChipFilter,
  type Transport,
} from "@t48/core";
import { readChipsFile } from "@t48/core/chips-file";
import { nodeUsbBackend } from "@t48/core/usb-node";
import { CH } from "../shared/channels";
import type { AppSettings, DiagEvent, JobEvent } from "../shared/api";
import { closeDecision } from "./close-policy";
import { DeviceService, JobBusyError } from "./device-service";
import { dialogText, type Locale } from "./dialog-text";
import {
  isDownloadUrl,
  sanitizeChipIds,
  validateDumpId,
  validateDiagPulls,
  validateJobSpec,
  validateNote,
  validateProfileCreate,
  validateSelfTestRequest,
} from "./ipc-validate";
import { migrateLegacyUserData } from "./migrate";
import { ProfileService, isProfileId } from "./profiles";
import { SettingsStore, withRecent } from "./settings";
import { smoke } from "./smoke";
import { checkForUpdate, releaseFetcher } from "./update-check";

const SIMULATOR = process.env.T48_SIMULATOR === "1" || process.argv.includes("--simulator");

// Test hooks (used by the end-to-end tests; harmless otherwise): isolated settings and
// backups, a slow simulator, and another update API.
if (process.env.T48_USER_DATA) app.setPath("userData", process.env.T48_USER_DATA);
const SIM_LATENCY_MS = Number(process.env.T48_SIM_LATENCY_MS ?? 0) || 0;
const UPDATE_API = process.env.T48_UPDATE_API;
const SIM_BUSY = process.env.T48_SIM_BUSY === "1";
/** Test hook: the simulated socket holds a chip with this ID (hex) instead of the selected chip's own. */
const SIM_CHIP_ID = process.env.T48_SIM_CHIP_ID
  ? Number.parseInt(process.env.T48_SIM_CHIP_ID, 16)
  : undefined;
/** Test hooks for the simulator's diagnostics: stuck pins ("5,9"), a weak USB port, a broken protection. */
const pinList = (value: string | undefined): number[] | undefined =>
  value ? value.split(",").map(Number).filter(Number.isInteger) : undefined;
const SIM_DIAG = {
  pins: {
    stuckLow: pinList(process.env.T48_SIM_STUCK_LOW),
    stuckHigh: pinList(process.env.T48_SIM_STUCK_HIGH),
  },
  rails: process.env.T48_SIM_USB_VOLTS ? { usb: Number(process.env.T48_SIM_USB_VOLTS) } : undefined,
  protectionBroken:
    process.env.T48_SIM_PROTECTION_BROKEN === "vpp"
      ? ("vpp" as const)
      : process.env.T48_SIM_PROTECTION_BROKEN === "vcc"
        ? ("vcc" as const)
        : undefined,
};
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SEARCH_RESULTS = 200;

let window: BrowserWindow | undefined;
let closing = false;

function locale(settings: AppSettings): Locale {
  if (settings.language !== "auto") return settings.language;
  return app.getLocale().toLowerCase().startsWith("de") ? "de" : "en";
}

function defaultBackupDir(): string {
  return (
    process.env.T48_BACKUP_DIR ?? join(app.getPath("documents"), "T48 Pro Programmer", "Backups")
  );
}

function profilesDir(): string {
  return join(app.getPath("userData"), "profiles");
}

function chipsPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, "chips.json")
    : join(app.getAppPath(), "..", "..", "data", "chips.json");
}

async function start(): Promise<void> {
  if (process.env.T48_SMOKE === "1") {
    await app.whenReady();
    app.exit(await smoke());
    return;
  }
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  // Closing the last window quits the app on every platform (also macOS).
  app.on("window-all-closed", () => app.quit());

  await app.whenReady();
  // The data folder used to be named after the npm package; bring the old settings and profiles along once.
  // (Not when a test hook chose its own folder.)
  if (!process.env.T48_USER_DATA) {
    await migrateLegacyUserData(
      join(app.getPath("appData"), "@t48", "app"),
      app.getPath("userData"),
    ).catch(() => undefined);
  }
  const settings = new SettingsStore(join(app.getPath("userData"), "settings.json"));
  await settings.load();
  const chips = createChipDatabase(readChipsFile(chipsPath()));
  const simulator = SIMULATOR
    ? new SimulatorTransport({
        latencyMs: SIM_LATENCY_MS,
        faults: { busy: SIM_BUSY, protectionBroken: SIM_DIAG.protectionBroken },
        pins: SIM_DIAG.pins,
        rails: SIM_DIAG.rails,
      })
    : undefined;
  const service = new DeviceService({
    createTransport: (): Transport => simulator ?? new UsbTransport(nodeUsbBackend),
    insertChip: (chip) => simulator?.insert(chip, SIM_CHIP_ID),
    chips,
    backupDir: () => settings.get().backupDir ?? defaultBackupDir(),
    keepReads: () => settings.get().historyKeepReads,
  });

  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  );
  Menu.setApplicationMenu(buildMenu());
  registerIpc(service, settings, chips);
  window = createWindow();

  const requestClose = async (): Promise<void> => {
    if (closing) return;
    const state = { busy: service.busy, live: service.live };
    let decision = closeDecision(state);
    if (decision === "ask") {
      const t = dialogText(locale(settings.get()));
      const { response } = await dialog.showMessageBox(window!, {
        type: "warning",
        message: t.busyTitle,
        detail: t.busyDetail,
        buttons: [t.cancelJob, t.keepOpen],
        defaultId: 1,
        cancelId: 1,
      });
      decision = closeDecision({ ...state, confirmed: response === 0 });
    }
    if (decision === "stay") return;
    if (decision === "cancel-and-close") {
      service.cancel();
      await service.stopLive();
      for (let i = 0; i < 100 && service.busy; i++) await new Promise((r) => setTimeout(r, 50));
    }
    closing = true;
    window?.destroy();
  };
  window.on("close", (event) => {
    if (closing) return;
    event.preventDefault();
    void requestClose();
  });
  app.on("before-quit", (event) => {
    if (closing) return;
    event.preventDefault();
    void requestClose();
  });

  window.webContents.once("did-finish-load", () => {
    // A failing update check (for example a read-only profile) must never disturb the app.
    void maybeCheckForUpdate(settings).catch(() => undefined);
  });
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 980,
    minHeight: 640,
    title: "T48 Pro Programmer",
    show: false,
    backgroundColor: "#0f1318",
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, "../renderer/index.html"));
  return win;
}

function buildMenu(): Menu {
  const dev = !app.isPackaged;
  return Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    { role: "editMenu" as const },
    {
      label: "View",
      submenu: [
        { role: "resetZoom" as const },
        { role: "zoomIn" as const },
        { role: "zoomOut" as const },
        { role: "togglefullscreen" as const },
        ...(dev ? [{ role: "toggleDevTools" as const }] : []),
      ],
    },
    { role: "windowMenu" as const },
  ]);
}

function registerIpc(
  service: DeviceService,
  settings: SettingsStore,
  chips: ReturnType<typeof createChipDatabase>,
): void {
  const send = (channel: string, payload: unknown): void => {
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
  };
  ipcMain.handle(CH.deviceStatus, () => service.probe());
  ipcMain.handle(CH.chipsSearch, (_e, query: unknown, filter: unknown) => {
    const hits = chips.search(
      typeof query === "string" ? query.slice(0, 200) : "",
      sanitizeFilter(filter),
    );
    return { total: hits.length, chips: hits.slice(0, MAX_SEARCH_RESULTS) };
  });
  ipcMain.handle(CH.chipsFacets, () => ({
    manufacturers: chips.manufacturers(),
    packages: chips.packages(),
  }));
  ipcMain.handle(CH.chipsByIds, (_e, ids: unknown) =>
    sanitizeChipIds(ids).flatMap((id) => {
      const chip = chips.get(id);
      return chip ? [chip] : [];
    }),
  );
  ipcMain.handle(CH.jobRun, async (_e, raw: unknown) => {
    const checked = validateJobSpec(raw);
    if (!checked.ok)
      return { ok: false, failure: { code: "INVALID_REQUEST", message: checked.message } };
    if (chips.get(checked.spec.chipId)) {
      // A chip a job was started for is a "recent" chip. Never let this hold up the job.
      void settings
        .update({ recentChips: withRecent(settings.get().recentChips, checked.spec.chipId) })
        .catch(() => undefined);
    }
    try {
      return await service.runJob(checked.spec, (event: JobEvent) => send(CH.jobEvent, event));
    } catch (error) {
      if (error instanceof JobBusyError)
        return { ok: false, failure: { code: "JOB_BUSY", message: error.message } };
      throw error;
    }
  });
  ipcMain.handle(CH.jobCancel, () => service.cancel());
  // Diagnostics: pins and rails are only read; the self-test needs an explicit "socket is empty".
  const diag = (event: DiagEvent): void => send(CH.diagEvent, event);
  ipcMain.handle(CH.diagStart, (_e, raw: unknown) => {
    const checked = validateDiagPulls(raw);
    if (!checked.ok)
      return { ok: false, failure: { code: "INVALID_REQUEST", message: checked.message } };
    return service.startLive({ pulls: checked.pulls }, diag);
  });
  ipcMain.handle(CH.diagStop, () => service.stopLive());
  ipcMain.handle(CH.diagSetPulls, async (_e, raw: unknown) => {
    const checked = validateDiagPulls(raw);
    if (checked.ok) await service.setLivePulls(checked.pulls);
  });
  ipcMain.handle(CH.diagScan, () => service.scan());
  ipcMain.handle(CH.diagSelfTest, (_e, raw: unknown) => {
    const checked = validateSelfTestRequest(raw);
    if (!checked.ok)
      return { ok: false, failure: { code: "SELFTEST_REFUSED", message: checked.message } };
    return service.selfTest({ socketEmpty: true }, diag);
  });
  // The history is the backup folder. The renderer names a dump by id only; the path is made here.
  const history = (): DumpHistory =>
    DumpHistory.shared(settings.get().backupDir ?? defaultBackupDir());
  ipcMain.handle(CH.historyList, () => history().list());
  ipcMain.handle(CH.historyRead, async (_e, raw: unknown) => {
    const id = validateDumpId(raw);
    if (!id.ok) return null;
    return history()
      .read(id.id)
      .catch(() => null);
  });
  ipcMain.handle(CH.historyNote, async (_e, rawId: unknown, rawNote: unknown) => {
    const id = validateDumpId(rawId);
    const note = validateNote(rawNote);
    if (!id.ok || !note.ok) return null;
    return history()
      .setNote(id.id, note.note)
      .catch(() => null);
  });
  ipcMain.handle(CH.historyRemove, async (_e, raw: unknown) => {
    const id = validateDumpId(raw);
    if (!id.ok) return false;
    return history()
      .remove(id.id)
      .then(
        () => true,
        () => false,
      );
  });
  ipcMain.handle(CH.historyReveal, (_e, raw: unknown) => {
    const id = validateDumpId(raw);
    if (id.ok) shell.showItemInFolder(history().path(id.id));
  });
  // Profiles: the main process shows the file dialogs itself, so no path ever comes from the renderer.
  const profiles = new ProfileService({
    dir: profilesDir(),
    chips,
    pickOpenPath: async () => {
      const picked = await dialog.showOpenDialog(window!, { properties: ["openFile"] });
      return picked.canceled ? null : (picked.filePaths[0] ?? null);
    },
    pickSavePath: async (suggestedName) => {
      const picked = await dialog.showSaveDialog(window!, { defaultPath: suggestedName });
      return picked.canceled || !picked.filePath ? null : picked.filePath;
    },
  });
  ipcMain.handle(CH.profilesList, () => profiles.list());
  ipcMain.handle(CH.profilesCreate, (_e, raw: unknown) => {
    const checked = validateProfileCreate(raw);
    if (!checked.ok) return { ok: false, code: "INVALID_REQUEST", message: checked.message };
    return profiles.create(checked.request);
  });
  ipcMain.handle(CH.profilesLoad, (_e, id: unknown) =>
    isProfileId(id) ? profiles.load(id) : null,
  );
  ipcMain.handle(CH.profilesAccept, (_e, id: unknown) =>
    isProfileId(id) ? profiles.accept(id) : null,
  );
  ipcMain.handle(CH.profilesRelink, (_e, id: unknown) =>
    isProfileId(id) ? profiles.relink(id) : null,
  );
  ipcMain.handle(CH.profilesRename, (_e, id: unknown, name: unknown) =>
    isProfileId(id) && typeof name === "string" ? profiles.rename(id, name) : null,
  );
  ipcMain.handle(CH.profilesRemove, (_e, id: unknown) =>
    isProfileId(id) ? profiles.remove(id) : undefined,
  );
  ipcMain.handle(CH.profilesMarkRun, (_e, id: unknown, ok: unknown) =>
    isProfileId(id) && typeof ok === "boolean" ? profiles.markRun(id, ok) : undefined,
  );
  ipcMain.handle(CH.filesOpen, async () => {
    const picked = await dialog.showOpenDialog(window!, { properties: ["openFile"] });
    const file = picked.filePaths[0];
    if (picked.canceled || !file) return null;
    return { name: basename(file), data: new Uint8Array(await readFile(file)) };
  });
  ipcMain.handle(CH.filesSave, async (_e, suggestedName: unknown, data: unknown) => {
    if (typeof suggestedName !== "string" || !(data instanceof Uint8Array)) return null;
    const picked = await dialog.showSaveDialog(window!, { defaultPath: basename(suggestedName) });
    if (picked.canceled || !picked.filePath) return null;
    await writeFile(picked.filePath, data);
    return basename(picked.filePath);
  });
  ipcMain.handle(CH.settingsGet, () => settings.get());
  ipcMain.handle(CH.settingsSet, (_e, patch: unknown) =>
    settings.update(
      typeof patch === "object" && patch !== null ? (patch as Partial<AppSettings>) : {},
    ),
  );
  ipcMain.handle(CH.updateCheck, () =>
    checkForUpdate(
      app.getVersion(),
      releaseFetcher(app.getVersion(), fetch, UPDATE_API),
      settings.get().skippedVersions,
    ),
  );
  ipcMain.handle(CH.updateSkip, (_e, version: unknown) =>
    typeof version === "string" ? settings.skipVersion(version) : undefined,
  );
  ipcMain.handle(CH.updateOpen, async (_e, url: unknown) => {
    if (isDownloadUrl(url)) await shell.openExternal(url as string);
  });
  ipcMain.handle(CH.appInfo, () => ({
    version: app.getVersion(),
    simulator: SIMULATOR,
    locale: app.getLocale(),
    platform: process.platform,
    backupDir: settings.get().backupDir ?? defaultBackupDir(),
    profilesDir: profilesDir(),
  }));
}

function sanitizeFilter(raw: unknown): ChipFilter {
  if (typeof raw !== "object" || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const text = (v: unknown): string | undefined =>
    typeof v === "string" && v.length < 200 ? v : undefined;
  return {
    manufacturer: text(r.manufacturer),
    type: text(r.type) as ChipFilter["type"],
    package: text(r.package),
    support: text(r.support) as ChipFilter["support"],
  };
}

async function maybeCheckForUpdate(settings: SettingsStore): Promise<void> {
  const current = settings.get();
  if (!current.updateCheck) return;
  if (current.lastUpdateCheck !== null && Date.now() - current.lastUpdateCheck < DAY_MS) return;
  await settings.update({ lastUpdateCheck: Date.now() });
  const info = await checkForUpdate(
    app.getVersion(),
    releaseFetcher(app.getVersion(), fetch, UPDATE_API),
    current.skippedVersions,
  );
  if (info && window && !window.isDestroyed()) window.webContents.send(CH.updateAvailable, info);
}

void start();
