import { useCallback, useEffect, useState } from "react";
import { useLang, useT } from "../i18n/context";
import { formatBytes } from "../lib/format";
import { formatAddress, shortHash, summariseDiff, type DiffSummary } from "../lib/history-view";
import { ConfirmDeleteDump } from "./Dialogs";
import type { DumpRecord } from "../../shared/api";

const api = window.t48;

interface Comparison {
  heading: string;
  summary: DiffSummary;
}

export function History(props: {
  /** The data in the editor, for "compare with the editor". */
  editorData: Uint8Array | undefined;
  folder: string;
  onOpen: (record: DumpRecord, data: Uint8Array) => void;
  onRestore: (record: DumpRecord, data: Uint8Array) => void;
}) {
  const t = useT();
  const lang = useLang();
  const [records, setRecords] = useState<DumpRecord[]>();
  const [selected, setSelected] = useState<string[]>([]);
  const [comparison, setComparison] = useState<Comparison>();
  const [notice, setNotice] = useState<string>();
  const [deleting, setDeleting] = useState<DumpRecord>();

  const reload = useCallback(async () => setRecords(await api.history.list()), []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const load = async (record: DumpRecord): Promise<Uint8Array | null> => {
    const data = await api.history.read(record.id);
    if (!data) {
      setNotice(t("history.error.missing"));
      void reload();
    }
    return data;
  };

  const toggle = (id: string): void =>
    setSelected((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now.slice(-1), id]));

  const label = (record: DumpRecord): string =>
    `${record.chipName} ${new Date(record.createdAt).toLocaleTimeString(lang)}`;

  const compare = async (): Promise<void> => {
    const [first, second] = selected.map((id) => records?.find((r) => r.id === id));
    if (!first) return;
    const a = await load(first);
    if (!a) return;
    let b: Uint8Array | null | undefined;
    let other: string;
    if (second) {
      b = await load(second);
      other = label(second);
    } else {
      b = props.editorData;
      other = t("history.compare.editor");
    }
    if (!b) return;
    setComparison({
      heading: t("history.compare.heading", { a: label(first), b: other }),
      summary: summariseDiff(a, b),
    });
  };

  const saveAs = async (record: DumpRecord): Promise<void> => {
    const data = await load(record);
    if (!data) return;
    const saved = await api.files.save(record.fileName, data);
    if (saved) setNotice(t("history.saved", { name: saved }));
  };

  const saveNote = async (record: DumpRecord, note: string): Promise<void> => {
    if (note.trim() === record.note) return;
    const updated = await api.history.setNote(record.id, note);
    if (updated) {
      setRecords((list) => list?.map((r) => (r.id === updated.id ? updated : r)));
    }
  };

  const remove = async (record: DumpRecord): Promise<void> => {
    setDeleting(undefined);
    await api.history.remove(record.id);
    setSelected((now) => now.filter((id) => id !== record.id));
    setComparison(undefined);
    await reload();
  };

  const canCompare = selected.length === 2 || (selected.length === 1 && !!props.editorData);
  const s = comparison?.summary;

  return (
    <section className="card history" aria-label={t("history.title")}>
      <h2>{t("history.title")}</h2>
      <p className="muted small">
        {t("history.intro")} <code>{props.folder}</code>
      </p>
      <div className="button-row">
        <button disabled={!canCompare} onClick={() => void compare()}>
          {t("history.compare")}
        </button>
        <span className="muted small">{t("history.compare.hint")}</span>
      </div>
      <div aria-live="polite">
        {notice && <p className="message info">{notice}</p>}
        {s && comparison && (
          <div className="message info" role="status">
            <strong>{comparison.heading}</strong>
            <p>
              {s.identical
                ? t("history.compare.identical")
                : t("history.compare.differs", {
                    bytes: s.differingBytes,
                    ranges: s.ranges,
                    address: formatAddress(s.first ?? 0),
                  })}
              {s.lengthDiff !== 0 &&
                ` ${t("history.compare.length", { bytes: Math.abs(s.lengthDiff) })}`}
            </p>
          </div>
        )}
      </div>
      {records && records.length === 0 && <p className="muted">{t("history.empty")}</p>}
      <ul className="history-list">
        {records?.map((r) => (
          <li key={r.id} className={`history-row${r.missing ? " missing" : ""}`}>
            <input
              type="checkbox"
              aria-label={t("history.select")}
              checked={selected.includes(r.id)}
              disabled={r.missing}
              onChange={() => toggle(r.id)}
            />
            <div className="when">
              <strong>{r.chipName}</strong>
              <span className="muted small">{new Date(r.createdAt).toLocaleString(lang)}</span>
            </div>
            <span className={`kind ${r.missing ? "missing" : r.kind}`}>
              {t(r.missing ? "history.kind.missing" : `history.kind.${r.kind}`)}
            </span>
            <span className="size">{formatBytes(r.size)}</span>
            <code className="hash" title={r.sha256 ?? ""}>
              {shortHash(r.sha256)}
            </code>
            <input
              className="note"
              aria-label={t("history.note")}
              placeholder={t("history.note")}
              defaultValue={r.note}
              maxLength={500}
              onBlur={(e) => void saveNote(r, e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <div className="row-actions">
              <button
                disabled={r.missing}
                onClick={() => void load(r).then((d) => d && props.onOpen(r, d))}
              >
                {t("history.open")}
              </button>
              <button
                disabled={r.missing || r.chipId === null}
                title={r.chipId === null ? t("history.unknownChip") : undefined}
                onClick={() => void load(r).then((d) => d && props.onRestore(r, d))}
              >
                {t("history.restore")}
              </button>
              <button disabled={r.missing} onClick={() => void saveAs(r)}>
                {t("history.saveAs")}
              </button>
              <button disabled={r.missing} onClick={() => void api.history.reveal(r.id)}>
                {t("history.reveal")}
              </button>
              <button className="danger" onClick={() => setDeleting(r)}>
                {t("history.delete")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {deleting && (
        <ConfirmDeleteDump
          name={deleting.fileName}
          backup={deleting.kind === "backup"}
          onCancel={() => setDeleting(undefined)}
          onConfirm={() => void remove(deleting)}
        />
      )}
    </section>
  );
}
