import { useCallback, useEffect, useRef, useState } from "react";
import {
  HexEditor,
  FormatError,
  decodeImage,
  encodeImage,
  type ImageFormat,
} from "@t48/core/tools";
import { Actions, type JobView, type Message } from "./components/Actions";
import { Calculator } from "./components/Calculator";
import { Diagnostics } from "./components/Diagnostics";
import { Editor } from "./components/Editor";
import { History } from "./components/History";
import { ChangedImageDialog, NewProfileDialog } from "./components/ProfileDialogs";
import { Profiles } from "./components/Profiles";
import { Registers } from "./components/Registers";
import { Tabs, type TabId } from "./components/Tabs";
import { ChipDetail } from "./components/ChipDetail";
import { ChipPicker, type Scope } from "./components/ChipPicker";
import { ConfirmDiscard, ConfirmWrite, SettingsDialog, UpdateDialog } from "./components/Dialogs";
import { Header } from "./components/Header";
import { I18nProvider, useT } from "./i18n/context";
import { hasKey, pickLanguage, type Key } from "./i18n";
import { filterChips, toggleFavorite } from "./lib/chip-lists";
import { formatBytes } from "./lib/format";
import { baseName } from "./lib/paths";
import { saveName } from "./lib/save-name";
import type {
  AppSettings,
  ChipEntry,
  DumpRecord,
  ChipFilter,
  DeviceState,
  JobOutcome,
  JobSpec,
  ProfileView,
  UpdateInfo,
} from "../shared/api";

const api = window.t48;
const POLL_MS = 4000;
const SEARCH_DEBOUNCE_MS = 150;
const DEFAULT_SETTINGS: AppSettings = {
  language: "auto",
  updateCheck: true,
  skippedVersions: [],
  lastUpdateCheck: null,
  backupDir: null,
  registerDisplay: { radix: 2, groupBits: 4, msbFirst: true, showNames: true, showReserved: true },
  historyKeepReads: 50,
  favoriteChips: [],
  recentChips: [],
};

export function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [info, setInfo] = useState<{
    version: string;
    simulator: boolean;
    locale: string;
    backupDir: string;
    profilesDir: string;
  }>();
  const lang = pickLanguage(settings.language, info?.locale ?? navigator.language);
  useEffect(() => {
    void api.settings.get().then(setSettings);
    void api.app.info().then(setInfo);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <I18nProvider lang={lang}>
      <Main settings={settings} setSettings={setSettings} info={info} />
    </I18nProvider>
  );
}

function Main({
  settings,
  setSettings,
  info,
}: {
  settings: AppSettings;
  setSettings: (s: AppSettings) => void;
  info: { version: string; simulator: boolean; backupDir: string; profilesDir: string } | undefined;
}) {
  const t = useT();
  const [device, setDevice] = useState<DeviceState>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ChipFilter>({});
  const [facets, setFacets] = useState<{ manufacturers: string[]; packages: string[] }>();
  const [result, setResult] = useState<{ total: number; chips: ChipEntry[] }>();
  const [chip, setChip] = useState<ChipEntry>();
  const [scope, setScope] = useState<Scope>("all");
  const [library, setLibrary] = useState<ChipEntry[]>();
  const [tab, setTab] = useState<TabId>("chip");
  const [editor, setEditor] = useState<HexEditor>();
  const [baseline, setBaseline] = useState<Uint8Array>();
  const [fileName, setFileName] = useState("");
  const [rev, setRev] = useState(0);
  const [editorNote, setEditorNote] = useState<string>();
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | undefined>();
  const [job, setJob] = useState<JobView>();
  const [message, setMessage] = useState<Message>();
  const [confirm, setConfirm] = useState<"write" | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [update, setUpdate] = useState<UpdateInfo>();
  /** Bumped when a profile was created, so the (already open) Profiles tab reloads its list. */
  const [profilesRev, setProfilesRev] = useState(0);
  const [profileDialog, setProfileDialog] = useState<"pick" | "buffer">();
  const [changedImage, setChangedImage] = useState<{ view: ProfileView; data: Uint8Array }>();
  /** The profile a pending or running write belongs to. */
  const [profileRun, setProfileRun] = useState<{ id: string; name: string }>();
  const running = useRef(false);

  const probe = useCallback(async () => {
    if (running.current) return;
    setDevice(await api.device.status());
  }, []);
  useEffect(() => {
    void probe();
    const id = setInterval(() => void probe(), POLL_MS);
    return () => clearInterval(id);
  }, [probe]);

  useEffect(() => {
    void api.chips.facets().then(setFacets);
    const offUpdate = api.update.onAvailable(setUpdate);
    const offJob = api.job.onEvent((event) => {
      if (event.type === "phase")
        setJob((j) => (j ? { ...j, phase: event.phase, done: 0, total: 0 } : j));
      if (event.type === "progress")
        setJob((j) => (j ? { ...j, done: event.done, total: event.total } : j));
    });
    return () => {
      offUpdate();
      offJob();
    };
  }, []);

  useEffect(() => {
    const id = setTimeout(
      () => void api.chips.search(query, filter).then(setResult),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [query, filter]);

  // Favourites and recents: the chips come from their ids, then the search text narrows them.
  useEffect(() => {
    if (scope === "all") return;
    const ids = scope === "favorites" ? settings.favoriteChips : settings.recentChips;
    let current = true;
    void api.chips.byIds(ids).then((chips) => current && setLibrary(chips));
    return () => {
      current = false;
    };
  }, [scope, settings.favoriteChips, settings.recentChips]);

  const failureMessage = (
    outcome: Extract<JobOutcome, { ok: false }>,
    spec?: JobSpec,
    forChip?: ChipEntry,
  ): Message => {
    const { code, message: detail, extra } = outcome.failure;
    if (code === "ABORTED") return { tone: "info", text: t("job.cancelled") };
    const key = `error.${code}`;
    return {
      tone: "error",
      text: t(hasKey(key) ? (key as Key) : "error.ERROR"),
      detail,
      preflight: (extra?.preflight as Message["preflight"]) ?? undefined,
      // The reference tool lets a read continue "at your own risk" (its -y); a write never offers this.
      retry:
        code === "CHIP_ID_MISMATCH" && spec?.kind === "read"
          ? {
              label: t("job.readIgnoringId"),
              run: () => void run({ ...spec, ignoreChipId: true }, forChip),
            }
          : undefined,
    };
  };

  /** Runs a job; resolves with whether it succeeded (a verify mismatch is not a success). */
  const run = async (spec: JobSpec, forChip: ChipEntry | undefined = chip): Promise<boolean> => {
    running.current = true;
    setMessage(undefined);
    setJob({
      kind: spec.kind,
      phase: spec.kind === "read" ? "read" : "preflight",
      done: 0,
      total: 0,
    });
    const outcome = await api.job.run(spec);
    setJob(undefined);
    running.current = false;
    void api.settings.get().then(setSettings); // the job's chip is now a "recent" chip
    if (!outcome.ok) {
      setMessage(failureMessage(outcome, spec, forChip));
      void probe();
      return false;
    }
    const { result: r } = outcome;
    if (r.kind === "read") {
      loadBuffer(`${forChip?.name ?? "chip"}.bin`, r.data);
      const kept = r.saved
        ? ` ${t(r.saved.duplicate ? "job.done.read.duplicate" : "job.done.read.saved")}`
        : r.saveError
          ? ` ${t("job.done.read.saveError", { error: r.saveError })}`
          : "";
      setMessage({
        tone: r.saveError ? "info" : "ok",
        text:
          t("job.done.read", { bytes: formatBytes(r.data.length), chip: forChip?.name ?? "" }) +
          kept,
      });
    } else if (r.kind === "write") {
      setMessage({
        tone: "ok",
        text: t("job.done.write", { file: r.backupFileName }),
        preflight: r.preflight,
      });
    } else if (r.ok) {
      setMessage({ tone: "ok", text: t("job.done.verifyOk") });
    } else {
      setMessage({
        tone: "error",
        text: t("job.done.verifyMismatch", { address: r.firstMismatch.toString(16) }),
      });
      return false;
    }
    return true;
  };

  /** Makes `data` the buffer of the editor (and the data the chip actions use). */
  const loadBuffer = (name: string, data: Uint8Array): void => {
    setEditor(new HexEditor(data));
    setBaseline(Uint8Array.from(data));
    setFileName(name);
    setEditorNote(undefined);
    setRev((n) => n + 1);
  };

  /** Runs `action` at once, or after the user agreed to discard unsaved edits. */
  const guard = (action: () => void): void => {
    if (editor?.dirty) setPendingDiscard(() => action);
    else action();
  };

  const openDump = (record: DumpRecord, data: Uint8Array): void =>
    guard(() => {
      loadBuffer(record.fileName, data);
      setMessage(undefined);
      setTab("editor");
    });

  /** Restore: the dump becomes the buffer and the normal write confirmation opens. */
  const restoreDump = (record: DumpRecord, data: Uint8Array): void =>
    guard(() => {
      void (async () => {
        const [target] = record.chipId ? await api.chips.byIds([record.chipId]) : [];
        setTab("chip");
        if (!target) {
          setMessage({ tone: "error", text: t("history.restore.noChip") });
          return;
        }
        setChip(target);
        loadBuffer(record.fileName, data);
        if (!target.canWrite) {
          setMessage({ tone: "error", text: t("actions.readOnly") });
        } else if (data.length !== target.codeSize) {
          setMessage({
            tone: "error",
            text: t("file.sizeMismatch", { bytes: data.length, expected: target.codeSize }),
          });
        } else if (!device?.connected) {
          setMessage({ tone: "info", text: t("actions.needDevice") });
        } else {
          setMessage(undefined);
          setConfirm("write");
        }
      })();
    });

  /** Remembers how a profile run ended; a Profiles tab that is already open reloads when it is written. */
  const recordRun = (id: string, ok: boolean): void =>
    void api.profiles.markRun(id, ok).then(() => setProfilesRev((n) => n + 1));

  /** Runs a stored profile: the same flow as by hand, nothing is skipped. */
  const runProfile = async (id: string): Promise<void> => {
    if (running.current) return;
    const loaded = await api.profiles.load(id);
    const fail = (text: string): void => {
      setTab("chip");
      setMessage({ tone: "error", text });
    };
    if (!loaded) return fail(t("profiles.error.gone"));
    const { view, data } = loaded;
    if (view.problem) {
      const [known] = await api.chips.byIds([view.profile.chipId]);
      const reason =
        view.problem.code === "SIZE_MISMATCH"
          ? t("file.sizeMismatch", {
              bytes: data?.length ?? view.profile.image?.size ?? 0,
              expected: known?.codeSize ?? 0,
            })
          : view.problem.code === "IMAGE_TOO_LARGE"
            ? t("profiles.problem.tooLarge")
            : t(
                view.problem.code === "UNKNOWN_CHIP"
                  ? "error.UNKNOWN_CHIP"
                  : "error.UNSUPPORTED_CHIP",
              );
      return fail(t("profiles.error.problem", { reason }));
    }
    if (view.image === "missing" || (view.profile.action !== "read" && !data))
      return fail(t("profiles.error.missing"));
    if (view.image === "changed" && data) {
      setChangedImage({ view, data });
      return;
    }
    await launchProfile(view, data);
  };

  const useChangedImage = async (): Promise<void> => {
    if (!changedImage) return;
    const { view, data } = changedImage;
    setChangedImage(undefined);
    const updated = await api.profiles.accept(view.id);
    await launchProfile(updated ?? view, data);
  };

  const launchProfile = async (view: ProfileView, data: Uint8Array | undefined): Promise<void> => {
    const { profile } = view;
    const [target] = await api.chips.byIds([profile.chipId]);
    if (!target) {
      setTab("chip");
      setMessage({ tone: "error", text: t("error.UNKNOWN_CHIP") });
      return;
    }
    guard(() => {
      void (async () => {
        setTab("chip");
        setChip(target);
        setMessage(undefined);
        if (profile.action !== "read" && data) {
          loadBuffer(profile.image ? baseName(profile.image.path) : "image.bin", data);
        }
        if (!device?.connected) {
          setMessage({ tone: "info", text: t("actions.needDevice") });
          return;
        }
        if (profile.action === "write") {
          setProfileRun({ id: view.id, name: profile.name });
          setConfirm("write");
          return;
        }
        const spec: JobSpec =
          profile.action === "read"
            ? { kind: "read", chipId: target.id }
            : { kind: "verify", chipId: target.id, data: data ?? new Uint8Array() };
        recordRun(view.id, await run(spec, target));
      })();
    });
  };

  const pickFile = (): Promise<{ name: string; data: Uint8Array } | null> => api.files.open();

  const openFile = (): void =>
    guard(() => {
      void (async () => {
        const file = await pickFile();
        if (!file) return;
        try {
          const image = decodeImage(file.data);
          loadBuffer(file.name, image.data);
          setMessage(undefined);
          setEditorNote(
            image.format === "bin"
              ? undefined
              : t("editor.imported", {
                  bytes: formatBytes(image.data.length),
                  format: image.format === "ihex" ? "Intel HEX" : "S-record",
                  start: image.start.toString(16).toUpperCase(),
                }),
          );
        } catch (error) {
          const detail = error instanceof FormatError ? error.message : String(error);
          setMessage({ tone: "error", text: t("editor.error"), detail });
        }
      })();
    });

  const saveAs = async (format: ImageFormat): Promise<void> => {
    if (!editor) return;
    const saved = await api.files.save(
      saveName(fileName, format),
      encodeImage(editor.data, format),
    );
    if (saved) {
      editor.markSaved();
      setBaseline(Uint8Array.from(editor.data));
      setFileName(saved);
      setEditorNote(t("editor.saved", { name: saved }));
      setRev((n) => n + 1);
    }
  };

  const decideUpdate = async (action: "cancel" | "download" | "skip"): Promise<void> => {
    if (!update) return;
    if (action === "download") await api.update.openDownload(update.url);
    if (action === "skip") await api.update.skip(update.version);
    setUpdate(undefined);
  };

  const changeSettings = async (patch: Partial<AppSettings>): Promise<void> =>
    setSettings(await api.settings.set(patch));

  const shown =
    scope === "all"
      ? result
      : library && {
          total: filterChips(library, query).length,
          chips: filterChips(library, query),
        };
  const favoriteIds = new Set(settings.favoriteChips);
  const starChip = (c: ChipEntry): void =>
    void changeSettings({ favoriteChips: toggleFavorite(settings.favoriteChips, c.id) });

  // The chip actions use the editor's current data, including unsaved edits.
  const buffer = editor ? { name: fileName, data: editor.data } : undefined;
  void rev;

  return (
    <div className="app">
      <Header
        device={device}
        simulator={info?.simulator ?? false}
        onRetry={() => void probe()}
        onSettings={() => setSettingsOpen(true)}
      />
      <Tabs active={tab} onChange={setTab} modified={editor?.dirty ?? false} />
      {tab === "chip" && (
        <main className="layout">
          <ChipPicker
            query={query}
            onQuery={setQuery}
            filter={filter}
            onFilter={setFilter}
            facets={facets}
            result={shown}
            selectedId={chip?.id}
            onSelect={setChip}
            scope={scope}
            onScope={setScope}
            favorites={favoriteIds}
            onToggleFavorite={starChip}
            scopeEmpty={
              (scope === "favorites" && settings.favoriteChips.length === 0) ||
              (scope === "recent" && settings.recentChips.length === 0)
            }
          />
          <div className="stack">
            <ChipDetail
              chip={chip}
              favorite={chip ? favoriteIds.has(chip.id) : false}
              onToggleFavorite={() => chip && starChip(chip)}
            />
            <Actions
              chip={chip}
              device={device}
              buffer={buffer}
              job={job}
              message={message}
              onRead={() => chip && guard(() => void run({ kind: "read", chipId: chip.id }))}
              onOpen={openFile}
              onSave={() => void saveAs("bin")}
              onWrite={() => setConfirm("write")}
              onVerify={() =>
                chip && buffer && void run({ kind: "verify", chipId: chip.id, data: buffer.data })
              }
              onSaveProfile={() => setProfileDialog(buffer ? "buffer" : "pick")}
              onCancel={() => void api.job.cancel()}
            />
          </div>
        </main>
      )}
      {tab === "profiles" && (
        <main className="page">
          <Profiles
            key={profilesRev}
            busy={job !== undefined}
            folder={info?.profilesDir ?? ""}
            onNew={() => setProfileDialog(editor ? "buffer" : "pick")}
            onRun={(id) => void runProfile(id)}
          />
        </main>
      )}
      {tab === "diagnostics" && (
        <main className="page">
          <Diagnostics device={device} jobRunning={job !== undefined} />
        </main>
      )}
      {tab === "history" && (
        <main className="page">
          <History
            editorData={editor?.data}
            folder={settings.backupDir ?? info?.backupDir ?? ""}
            onOpen={openDump}
            onRestore={restoreDump}
          />
        </main>
      )}
      {tab === "editor" && (
        <main className="page">
          <Editor
            editor={editor}
            baseline={baseline}
            fileName={fileName}
            rev={rev}
            note={editorNote}
            onChanged={() => setRev((n) => n + 1)}
            onOpen={openFile}
            onSave={(format) => void saveAs(format)}
            pickFile={pickFile}
          />
        </main>
      )}
      {tab === "calculator" && (
        <main className="page">
          <Calculator />
        </main>
      )}
      {tab === "registers" && (
        <main className="page">
          <Registers
            display={settings.registerDisplay}
            onDisplay={(d) => void changeSettings({ registerDisplay: d })}
            data={editor?.data}
          />
        </main>
      )}
      {pendingDiscard && (
        <ConfirmDiscard
          onCancel={() => setPendingDiscard(undefined)}
          onConfirm={() => {
            const action = pendingDiscard;
            setPendingDiscard(undefined);
            action();
          }}
        />
      )}
      {confirm === "write" && chip && buffer && (
        <ConfirmWrite
          chip={chip.name}
          bytes={formatBytes(buffer.data.length)}
          profile={profileRun?.name}
          onCancel={() => {
            setConfirm(undefined);
            setProfileRun(undefined);
          }}
          onConfirm={() => {
            const from = profileRun;
            setConfirm(undefined);
            setProfileRun(undefined);
            void run({ kind: "write", chipId: chip.id, data: buffer.data }).then((ok) => {
              if (from) recordRun(from.id, ok);
            });
          }}
        />
      )}
      {profileDialog && (
        <NewProfileDialog
          chip={chip}
          editorData={editor?.data}
          fileName={fileName}
          initialSource={profileDialog}
          onClose={() => setProfileDialog(undefined)}
          onCreated={() => {
            setProfileDialog(undefined);
            setProfilesRev((n) => n + 1);
            setTab("profiles");
          }}
        />
      )}
      {changedImage && (
        <ChangedImageDialog
          profile={changedImage.view.profile.name}
          file={baseName(changedImage.view.profile.image?.path ?? "")}
          onCancel={() => setChangedImage(undefined)}
          onUse={() => void useChangedImage()}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          version={info?.version ?? ""}
          backupDir={settings.backupDir ?? info?.backupDir ?? ""}
          onChange={(p) => void changeSettings(p)}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {update && (
        <UpdateDialog
          update={update}
          current={info?.version ?? ""}
          onCancel={() => void decideUpdate("cancel")}
          onDownload={() => void decideUpdate("download")}
          onSkip={() => void decideUpdate("skip")}
        />
      )}
    </div>
  );
}
