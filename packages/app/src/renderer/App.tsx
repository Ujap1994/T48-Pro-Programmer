import { useCallback, useEffect, useRef, useState } from "react";
import { Actions, type FileBuffer, type JobView, type Message } from "./components/Actions";
import { ChipDetail } from "./components/ChipDetail";
import { ChipPicker } from "./components/ChipPicker";
import { ConfirmWrite, SettingsDialog, UpdateDialog } from "./components/Dialogs";
import { Header } from "./components/Header";
import { I18nProvider, useT } from "./i18n/context";
import { hasKey, pickLanguage, type Key } from "./i18n";
import { formatBytes } from "./lib/format";
import type {
  AppSettings,
  ChipEntry,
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
  const [buffer, setBuffer] = useState<FileBuffer>();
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
    if (!outcome.ok) {
      setMessage(failureMessage(outcome));
      void probe();
      return;
    }
    const { result: r } = outcome;
    if (r.kind === "read") {
      setBuffer({ name: `${chip?.name ?? "chip"}.bin`, data: r.data });
      setMessage({
        tone: "ok",
        text: t("job.done.read", { bytes: formatBytes(r.data.length), chip: chip?.name ?? "" }),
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

  const openFile = async (): Promise<void> => {
    const file = await api.files.open();
    if (file) {
      setBuffer(file);
      setMessage(undefined);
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

  return (
    <div className="app">
      <Header
        device={device}
        simulator={info?.simulator ?? false}
        onRetry={() => void probe()}
        onSettings={() => setSettingsOpen(true)}
      />
      <main className="layout">
        <ChipPicker
          query={query}
          onQuery={setQuery}
          filter={filter}
          onFilter={setFilter}
          facets={facets}
          result={result}
          selectedId={chip?.id}
          onSelect={setChip}
        />
        <div className="stack">
          <ChipDetail chip={chip} />
          <Actions
            chip={chip}
            device={device}
            buffer={buffer}
            job={job}
            message={message}
            onRead={() => chip && void run({ kind: "read", chipId: chip.id })}
            onOpen={() => void openFile()}
            onSave={() => buffer && void api.files.save(buffer.name, buffer.data)}
            onWrite={() => setConfirm("write")}
            onVerify={() =>
              chip && buffer && void run({ kind: "verify", chipId: chip.id, data: buffer.data })
            }
            onCancel={() => void api.job.cancel()}
          />
        </div>
      </main>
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
