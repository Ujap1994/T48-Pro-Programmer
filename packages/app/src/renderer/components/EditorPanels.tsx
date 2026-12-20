import { useMemo, useState } from "react";
import {
  CalcError,
  SearchError,
  allChecksums,
  decodeImage,
  diffBuffers,
  findNext,
  inspect,
  nextRange,
  parseInteger,
  parseSearch,
  replaceAll,
  type HexEditor,
} from "@t48/core/tools";
import { useT } from "../i18n/context";
import { formatBytes } from "../lib/format";

const hex = (n: number): string => n.toString(16).toUpperCase();

export function FindBar(props: {
  editor: HexEditor;
  selection: { start: number; end: number } | undefined;
  cursor: number;
  onSelect: (start: number, length: number) => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"hex" | "ascii">("hex");
  const [replacement, setReplacement] = useState("");
  const [note, setNote] = useState("");

  const run = (direction: 1 | -1): void => {
    try {
      const pattern = parseSearch(query, mode);
      const from =
        direction === 1
          ? props.selection
            ? props.selection.end + 1
            : props.cursor + 1
          : props.selection
            ? props.selection.start
            : props.cursor;
      const hit = findNext(props.editor.data, pattern, from, direction);
      if (hit < 0) setNote(t("editor.find.notFound"));
      else {
        props.onSelect(hit, pattern.bytes.length);
        setNote(t("editor.find.found", { offset: hex(hit) }));
      }
    } catch (error) {
      setNote(error instanceof SearchError ? error.message : String(error));
    }
  };
  const replace = (): void => {
    try {
      const pattern = parseSearch(query, mode);
      const bytes =
        mode === "hex" ? parseSearch(replacement, "hex") : parseSearch(replacement, "ascii");
      if (bytes.mask.some((m) => m === 0)) throw new SearchError(t("editor.find.hexHint"));
      const count = replaceAll(props.editor, pattern, bytes.bytes);
      props.onChanged();
      setNote(t("editor.find.replaced", { count }));
    } catch (error) {
      setNote(error instanceof SearchError ? error.message : String(error));
    }
  };
  return (
    <div className="bar" role="search">
      <label className="field grow">
        <span>{t("editor.find.query")}</span>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run(e.shiftKey ? -1 : 1)}
          placeholder={mode === "hex" ? t("editor.find.hexHint") : t("editor.find.asciiHint")}
          spellCheck={false}
          aria-label={t("editor.find.query")}
        />
      </label>
      <select
        value={mode}
        onChange={(e) => setMode(e.target.value as "hex" | "ascii")}
        aria-label={t("editor.mode")}
      >
        <option value="hex">{t("editor.mode.hex")}</option>
        <option value="ascii">{t("editor.mode.ascii")}</option>
      </select>
      <button onClick={() => run(-1)}>{t("editor.find.prev")}</button>
      <button onClick={() => run(1)}>{t("editor.find.next")}</button>
      <label className="field grow">
        <span>{t("editor.find.replaceWith")}</span>
        <input
          value={replacement}
          onChange={(e) => setReplacement(e.target.value)}
          spellCheck={false}
          aria-label={t("editor.find.replaceWith")}
        />
      </label>
      <button onClick={replace}>{t("editor.find.replaceAll")}</button>
      <button className="ghost" onClick={props.onClose} aria-label={t("editor.find.close")}>
        ✕
      </button>
      <span className="muted small bar-note" role="status">
        {note}
      </span>
    </div>
  );
}

export function GotoBar(props: {
  length: number;
  onGo: (offset: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [error, setError] = useState(false);
  const go = (): void => {
    try {
      const n = parseInteger(text);
      if (n < 0n || n >= BigInt(props.length)) throw new CalcError("range");
      setError(false);
      props.onGo(Number(n));
      props.onClose();
    } catch {
      setError(true);
    }
  };
  return (
    <div className="bar">
      <label className="field grow">
        <span>{t("editor.goto.label")}</span>
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && go()}
          aria-invalid={error}
          spellCheck={false}
        />
      </label>
      <button className="primary" onClick={go}>
        {t("editor.goto.go")}
      </button>
      <button className="ghost" onClick={props.onClose} aria-label={t("editor.find.close")}>
        ✕
      </button>
      {error && <span className="calc-error small">{t("editor.goto.invalid")}</span>}
    </div>
  );
}

export function FillBar(props: {
  editor: HexEditor;
  selection: { start: number; length: number } | undefined;
  onChanged: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const [pattern, setPattern] = useState("FF");
  const [error, setError] = useState("");
  const apply = (): void => {
    if (!props.selection) {
      setError(t("editor.fill.needSelection"));
      return;
    }
    try {
      const p = parseSearch(pattern, "hex");
      if (p.mask.some((m) => m === 0)) throw new SearchError(t("editor.fill.pattern"));
      props.editor.fill(props.selection.start, props.selection.length, p.bytes);
      props.onChanged();
      props.onClose();
    } catch (e) {
      setError(e instanceof SearchError ? e.message : String(e));
    }
  };
  return (
    <div className="bar">
      <strong>{t("editor.fill.title")}</strong>
      <label className="field grow">
        <span>{t("editor.fill.pattern")}</span>
        <input
          autoFocus
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && apply()}
          spellCheck={false}
        />
      </label>
      <span className="muted small">
        {props.selection
          ? t("editor.fill.range", {
              length: props.selection.length,
              start: hex(props.selection.start),
            })
          : t("editor.fill.needSelection")}
      </span>
      <button className="primary" onClick={apply}>
        {t("editor.fill.apply")}
      </button>
      <button className="ghost" onClick={props.onClose} aria-label={t("editor.find.close")}>
        ✕
      </button>
      {error && <span className="calc-error small">{error}</span>}
    </div>
  );
}

const fmt = (v: number | bigint | undefined): string =>
  v === undefined
    ? "—"
    : typeof v === "bigint"
      ? v.toString()
      : Number.isInteger(v)
        ? String(v)
        : String(Number(v.toPrecision(8)));

export function InspectorPanel({ data, cursor }: { data: Uint8Array; cursor: number }) {
  const t = useT();
  const v = inspect(data, cursor);
  const rows: [string, number | bigint | undefined][] = [
    ["int8", v.int8],
    ["uint8", v.uint8],
    ["int16 LE", v.int16le],
    ["uint16 LE", v.uint16le],
    ["int16 BE", v.int16be],
    ["uint16 BE", v.uint16be],
    ["int32 LE", v.int32le],
    ["uint32 LE", v.uint32le],
    ["int32 BE", v.int32be],
    ["uint32 BE", v.uint32be],
    ["int64 LE", v.int64le],
    ["int64 BE", v.int64be],
    ["float32 LE", v.float32le],
    ["float64 LE", v.float64le],
  ];
  return (
    <div className="panel-body">
      <h3>{t("editor.inspector")}</h3>
      {v.uint8 === undefined ? (
        <p className="muted">{t("editor.inspector.none")}</p>
      ) : (
        <table className="inspector" data-testid="inspector">
          <tbody>
            {rows.map(([name, value]) => (
              <tr key={name}>
                <th>{name}</th>
                <td>{fmt(value)}</td>
              </tr>
            ))}
            <tr>
              <th>ASCII</th>
              <td>
                <code>{v.ascii}</code>
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  );
}

export function BookmarksPanel({
  editor,
  onGo,
  onChanged,
}: {
  editor: HexEditor;
  onGo: (offset: number) => void;
  onChanged: () => void;
}) {
  const t = useT();
  return (
    <div className="panel-body">
      <h3>{t("editor.bookmarks")}</h3>
      {editor.bookmarks.length === 0 ? (
        <p className="muted small">{t("editor.bookmarks.none")}</p>
      ) : (
        <ul className="bookmark-list">
          {editor.bookmarks.map((offset) => (
            <li key={offset}>
              <button className="link" onClick={() => onGo(offset)}>
                0x{hex(offset).padStart(8, "0")}
              </button>
              <button
                className="ghost small"
                aria-label={`${t("editor.bookmark")} ✕`}
                onClick={() => {
                  editor.toggleBookmark(offset);
                  onChanged();
                }}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type Reference = { kind: "original" } | { kind: "file"; name: string; data: Uint8Array };

export function DiffPanel(props: {
  editor: HexEditor;
  baseline: Uint8Array | undefined;
  rev: number;
  reference: Reference | undefined;
  onReference: (r: Reference | undefined) => void;
  pickFile: () => Promise<{ name: string; data: Uint8Array } | null>;
  cursor: number;
  onSelect: (start: number, length: number) => void;
}) {
  const t = useT();
  const [error, setError] = useState("");
  const refData = props.reference?.kind === "original" ? props.baseline : props.reference?.data;
  const diff = useMemo(
    () => (refData ? diffBuffers(refData, props.editor.data) : undefined),
    [refData, props.rev, props.editor],
  );
  const choose = async (): Promise<void> => {
    setError("");
    const file = await props.pickFile();
    if (!file) return;
    try {
      props.onReference({ kind: "file", name: file.name, data: decodeImage(file.data).data });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const jump = (direction: 1 | -1): void => {
    const r = diff && nextRange(diff.ranges, props.cursor, direction);
    if (r)
      props.onSelect(r.start, Math.min(r.length, Math.max(1, props.editor.data.length - r.start)));
  };
  return (
    <div className="panel-body">
      <h3>{t("editor.diff.title")}</h3>
      <div className="button-col">
        <button onClick={() => props.onReference({ kind: "original" })} disabled={!props.baseline}>
          {t("editor.diff.original")}
        </button>
        <button onClick={() => void choose()}>{t("editor.diff.file")}</button>
      </div>
      {error && <p className="calc-error small">{error}</p>}
      {props.reference && diff && (
        <div data-testid="diff-summary">
          <p className="small muted">
            {props.reference.kind === "file"
              ? t("editor.diff.against", { name: props.reference.name })
              : t("editor.diff.original")}
          </p>
          <p>
            {diff.identical
              ? t("editor.diff.identical")
              : t("editor.diff.summary", {
                  bytes: diff.differingBytes,
                  ranges: diff.ranges.length,
                })}
          </p>
          {diff.lengthDiff !== 0 && (
            <p className="warning small">
              {t("editor.diff.lengthDiff", { bytes: Math.abs(diff.lengthDiff) })}
            </p>
          )}
          <div className="button-row">
            <button onClick={() => jump(-1)} disabled={diff.identical}>
              {t("editor.diff.prev")}
            </button>
            <button onClick={() => jump(1)} disabled={diff.identical}>
              {t("editor.diff.next")}
            </button>
            <button className="ghost" onClick={() => props.onReference(undefined)}>
              {t("editor.diff.clear")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ChecksumsPanel({
  data,
  selection,
}: {
  data: Uint8Array;
  selection: { start: number; length: number } | undefined;
}) {
  const t = useT();
  const [rows, setRows] = useState<{ name: string; value: string }[]>();
  const scope = selection
    ? data.subarray(selection.start, selection.start + selection.length)
    : data;
  return (
    <div className="panel-body">
      <h3>{t("editor.checksums.title")}</h3>
      <p className="small muted">
        {selection
          ? t("editor.checksums.scopeSelection", { size: formatBytes(scope.length) })
          : t("editor.checksums.scopeAll", { size: formatBytes(scope.length) })}
      </p>
      <button className="primary" onClick={() => setTimeout(() => setRows(allChecksums(scope)), 0)}>
        {t("editor.checksums.calculate")}
      </button>
      {rows && (
        <table className="inspector" data-testid="checksums">
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <th>{r.name}</th>
                <td>
                  <code>{r.value}</code>
                </td>
                <td>
                  <button
                    className="small"
                    onClick={() => void navigator.clipboard?.writeText(r.value)}
                  >
                    {t("editor.checksums.copy")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
