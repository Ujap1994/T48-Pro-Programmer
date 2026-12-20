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
import { Editor } from "./components/Editor";
import { History } from "./components/History";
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
import { saveName } from "./lib/save-name";
import type {
  AppSettings,
  ChipEntry,
  DumpRecord,
  ChipFilter,
  DeviceState,
  JobOutcome,
  JobSpec,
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
  info: { version: string; simulator: boolean; backupDir: string } | undefined;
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

  const failureMessage = (outcome: Extract<JobOutcome, { ok: false }>): Message => {
    const { code, message: detail, extra } = outcome.failure;
    if (code === "ABORTED") return { tone: "info", text: t("job.cancelled") };
    const key = `error.${code}`;
    return {
      tone: "error",
      text: t(hasKey(key) ? (key as Key) : "error.ERROR"),
      detail,
      preflight: (extra?.preflight as Message["preflight"]) ?? undefined,
    };
  };

  const run = async (spec: JobSpec): Promise<void> => {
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
      setMessage(failureMessage(outcome));
      void probe();
      return;
    }
    const { result: r } = outcome;
    if (r.kind === "read") {
      loadBuffer(`${chip?.name ?? "chip"}.bin`, r.data);
      const kept = r.saved
        ? ` ${t(r.saved.duplicate ? "job.done.read.duplicate" : "job.done.read.saved")}`
        : r.saveError
          ? ` ${t("job.done.read.saveError", { error: r.saveError })}`
          : "";
      setMessage({
        tone: r.saveError ? "info" : "ok",
        text:
          t("job.done.read", { bytes: formatBytes(r.data.length), chip: chip?.name ?? "" }) + kept,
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
    }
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
        if (target.support === "listed") {
          setMessage({ tone: "error", text: t("error.UNSUPPORTED_CHIP") });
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
              onCancel={() => void api.job.cancel()}
            />
          </div>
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
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => {
            setConfirm(undefined);
            void run({ kind: "write", chipId: chip.id, data: buffer.data });
          }}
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
