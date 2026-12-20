import { useEffect, useMemo, useRef, useState } from "react";
import { bytesToAscii, diffBuffers, type HexEditor, type ImageFormat } from "@t48/core/tools";
import { useT } from "../i18n/context";
import { asciiKey, nextCursor, selectionRange, typeNibble, type NavKey } from "../lib/editor-view";
import { formatBytes, visibleRows } from "../lib/format";
import {
  BookmarksPanel,
  ChecksumsPanel,
  DiffPanel,
  FillBar,
  FindBar,
  GotoBar,
  InspectorPanel,
  type Reference,
} from "./EditorPanels";

const PER_ROW = 16;
const ROW_H = 22;
const VIEW_H = 420;
const NAV_KEYS = new Set<string>([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);
type PanelId = "inspector" | "bookmarks" | "diff" | "checksums";
const hex2 = (n: number): string => n.toString(16).padStart(2, "0");

export interface EditorProps {
  editor: HexEditor | undefined;
  baseline: Uint8Array | undefined;
  fileName: string;
  rev: number;
  note: string | undefined;
  onChanged: () => void;
  onOpen: () => void;
  onSave: (format: ImageFormat) => void;
  pickFile: () => Promise<{ name: string; data: Uint8Array } | null>;
}

export function Editor(props: EditorProps) {
  const t = useT();
  const { editor, baseline, rev } = props;
  const [cursor, setCursor] = useState(0);
  const [anchor, setAnchor] = useState<number>();
  const [mode, setMode] = useState<"hex" | "ascii">("hex");
  const [nibble, setNibble] = useState<0 | 1>(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [panel, setPanel] = useState<PanelId>("inspector");
  const [bar, setBar] = useState<"find" | "goto" | "fill">();
  const [reference, setReference] = useState<Reference>();
  const [format, setFormat] = useState<ImageFormat>("bin");
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCursor(0);
    setAnchor(undefined);
    setNibble(0);
    setScrollTop(0);
    setReference(undefined);
    setBar(undefined);
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [editor]);

  const length = editor?.data.length ?? 0;
  const sel =
    anchor !== undefined && anchor !== cursor ? selectionRange(anchor, cursor) : undefined;
  const refData = reference?.kind === "original" ? baseline : reference?.data;
  const diffRanges = useMemo(
    () => (editor && refData ? diffBuffers(refData, editor.data).ranges : []),
    [editor, refData, rev],
  );

  if (!editor) {
    return (
      <section className="card editor-empty">
        <p className="muted">{t("editor.empty")}</p>
        <button className="primary" onClick={props.onOpen}>
          {t("editor.open")}
        </button>
      </section>
    );
  }

  const ensureVisible = (offset: number): void => {
    const el = scroller.current;
    if (!el) return;
    const top = Math.floor(offset / PER_ROW) * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + VIEW_H) el.scrollTop = top + ROW_H - VIEW_H;
  };
  const moveTo = (offset: number, extend = false): void => {
    setAnchor(extend ? (anchor ?? cursor) : undefined);
    setCursor(offset);
    setNibble(0);
    ensureVisible(offset);
  };
  const select = (start: number, count: number): void => {
    setAnchor(start);
    setCursor(Math.min(length - 1, start + count - 1));
    setNibble(0);
    ensureVisible(start);
    grid.current?.focus();
  };
  const changed = (): void => props.onChanged();

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === "z") {
      e.preventDefault();
      if (e.shiftKey ? editor.redo() : editor.undo()) changed();
    } else if (mod && key === "y") {
      e.preventDefault();
      if (editor.redo()) changed();
    } else if (mod && key === "f") {
      e.preventDefault();
      setBar("find");
    } else if (mod && key === "g") {
      e.preventDefault();
      setBar("goto");
    } else if (mod && key === "b") {
      e.preventDefault();
      editor.toggleBookmark(cursor);
      changed();
    } else if (mod) {
      return;
    } else if (NAV_KEYS.has(e.key)) {
      e.preventDefault();
      moveTo(nextCursor(cursor, e.key as NavKey, length, PER_ROW), e.shiftKey);
    } else if (e.key === "Escape") {
      setAnchor(undefined);
    } else if (mode === "hex") {
      const next = typeNibble(editor.data[cursor] ?? 0, nibble, e.key);
      if (next === undefined) return;
      e.preventDefault();
      editor.setByte(cursor, next, { merge: nibble === 1 });
      changed();
      if (nibble === 0) setNibble(1);
      else moveTo(Math.min(length - 1, cursor + 1));
    } else {
      const code = asciiKey(e.key);
      if (code === undefined) return;
      e.preventDefault();
      editor.setByte(cursor, code);
      changed();
      moveTo(Math.min(length - 1, cursor + 1));
    }
  };

  const onCellDown = (offset: number, e: React.MouseEvent): void => {
    e.preventDefault();
    grid.current?.focus();
    setAnchor(e.shiftKey ? (anchor ?? cursor) : offset);
    setCursor(offset);
    setNibble(0);
  };
  const onCellEnter = (offset: number, e: React.MouseEvent): void => {
    if (e.buttons === 1) setCursor(offset);
  };

  const totalRows = Math.ceil(length / PER_ROW);
  const { first, last } = visibleRows({
    scrollTop,
    rowHeight: ROW_H,
    viewportHeight: VIEW_H,
    totalRows,
    overscan: 6,
  });
  const windowStart = first * PER_ROW;
  const windowEnd = last * PER_ROW;
  const nearbyDiffs = diffRanges.filter(
    (r) => r.start < windowEnd && r.start + r.length > windowStart,
  );
  const bookmarks = new Set(editor.bookmarks);
  const inDiff = (o: number): boolean =>
    nearbyDiffs.some((r) => o >= r.start && o < r.start + r.length);
  const baseOk = baseline !== undefined && baseline.length === length;

  const cellClass = (o: number): string => {
    let c = "cell";
    if (o === cursor) c += " cursor";
    if (sel && o >= sel.start && o <= sel.end) c += " selected";
    if (baseOk && baseline![o] !== editor.data[o]) c += " changed";
    if (inDiff(o)) c += " diff";
    if (bookmarks.has(o)) c += " bookmark";
    return c;
  };

  const rows = [];
  for (let row = first; row < last; row++) {
    const base = row * PER_ROW;
    const count = Math.min(PER_ROW, length - base);
    rows.push(
      <div className="ed-row" key={row} style={{ height: ROW_H }}>
        <span className="hex-offset">{base.toString(16).padStart(8, "0")}</span>
        <span className="ed-bytes">
          {Array.from({ length: count }, (_, i) => {
            const o = base + i;
            return (
              <span
                key={o}
                className={cellClass(o)}
                data-offset={o}
                onMouseDown={(e) => onCellDown(o, e)}
                onMouseEnter={(e) => onCellEnter(o, e)}
              >
                {hex2(editor.data[o] ?? 0)}
              </span>
            );
          })}
        </span>
        <span className="ed-ascii">
          {Array.from(bytesToAscii(editor.data.subarray(base, base + count)), (ch, i) => {
            const o = base + i;
            return (
              <span
                key={o}
                className={cellClass(o)}
                onMouseDown={(e) => onCellDown(o, e)}
                onMouseEnter={(e) => onCellEnter(o, e)}
              >
                {ch}
              </span>
            );
          })}
        </span>
      </div>,
    );
  }

  return (
    <section className="editor" aria-label={t("tab.editor")}>
      <div className="card editor-main">
        <div className="toolbar">
          <button onClick={props.onOpen}>{t("editor.open")}</button>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as ImageFormat)}
            aria-label={t("editor.saveAs")}
          >
            <option value="bin">{t("editor.format.bin")}</option>
            <option value="ihex">{t("editor.format.ihex")}</option>
            <option value="srec">{t("editor.format.srec")}</option>
          </select>
          <button onClick={() => props.onSave(format)}>{t("editor.saveAs")}</button>
          <span className="sep" />
          <button
            onClick={() => editor.undo() && changed()}
            aria-label={t("editor.undo")}
            title={`${t("editor.undo")} (Ctrl/Cmd+Z)`}
          >
            ↶ {t("editor.undo")}
          </button>
          <button
            onClick={() => editor.redo() && changed()}
            aria-label={t("editor.redo")}
            title={`${t("editor.redo")} (Ctrl/Cmd+Shift+Z)`}
          >
            ↷ {t("editor.redo")}
          </button>
          <span className="sep" />
          <button onClick={() => setBar("find")}>{t("editor.find")}</button>
          <button onClick={() => setBar("goto")}>{t("editor.goto")}</button>
          <button onClick={() => setBar("fill")}>{t("editor.fill")}</button>
          <button
            onClick={() => {
              editor.toggleBookmark(cursor);
              changed();
              setPanel("bookmarks");
            }}
          >
            {t("editor.bookmark")}
          </button>
          <span className="spacer" />
          <label className="inline-label">
            <span>{t("editor.mode")}</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as "hex" | "ascii")}>
              <option value="hex">{t("editor.mode.hex")}</option>
              <option value="ascii">{t("editor.mode.ascii")}</option>
            </select>
          </label>
        </div>

        {bar === "find" && (
          <FindBar
            editor={editor}
            cursor={cursor}
            selection={sel}
            onSelect={select}
            onChanged={changed}
            onClose={() => setBar(undefined)}
          />
        )}
        {bar === "goto" && (
          <GotoBar length={length} onGo={(o) => moveTo(o)} onClose={() => setBar(undefined)} />
        )}
        {bar === "fill" && (
          <FillBar
            editor={editor}
            selection={sel ? { start: sel.start, length: sel.length } : undefined}
            onChanged={changed}
            onClose={() => setBar(undefined)}
          />
        )}

        <div className="status-line" aria-live="polite">
          <strong>{props.fileName}</strong>
          <span>{t("editor.size", { size: formatBytes(length) })}</span>
          {editor.dirty && <span className="badge experimental">{t("editor.modified")}</span>}
          <span className="muted">
            {t("editor.cursor", { offset: cursor.toString(16).toUpperCase() })}
          </span>
          {sel && (
            <span className="muted">
              {t("editor.selection", {
                length: sel.length,
                start: sel.start.toString(16).toUpperCase(),
              })}
            </span>
          )}
          {props.note && <span className="muted">{props.note}</span>}
        </div>

        <div
          ref={grid}
          className="ed-grid"
          tabIndex={0}
          role="grid"
          aria-label={t("editor.grid")}
          onKeyDown={onKeyDown}
          data-testid="editor-grid"
        >
          <div
            className="ed-scroll"
            ref={scroller}
            style={{ height: VIEW_H }}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          >
            <div style={{ height: totalRows * ROW_H, position: "relative" }}>
              <div style={{ position: "absolute", top: first * ROW_H, left: 0, right: 0 }}>
                {rows}
              </div>
            </div>
          </div>
        </div>
      </div>

      <aside className="card editor-side">
        <div className="side-tabs" role="tablist">
          {(["inspector", "bookmarks", "diff", "checksums"] as PanelId[]).map((id) => (
            <button
              key={id}
              role="tab"
              aria-selected={panel === id}
              className={panel === id ? "tab active small" : "tab small"}
              onClick={() => setPanel(id)}
            >
              {id === "inspector"
                ? t("editor.inspector")
                : id === "bookmarks"
                  ? t("editor.bookmarks")
                  : id === "diff"
                    ? t("editor.compare")
                    : t("editor.checksums")}
            </button>
          ))}
        </div>
        {panel === "inspector" && <InspectorPanel data={editor.data} cursor={cursor} />}
        {panel === "bookmarks" && (
          <BookmarksPanel editor={editor} onGo={(o) => moveTo(o)} onChanged={changed} />
        )}
        {panel === "diff" && (
          <DiffPanel
            editor={editor}
            baseline={baseline}
            rev={rev}
            reference={reference}
            onReference={setReference}
            pickFile={props.pickFile}
            cursor={cursor}
            onSelect={select}
          />
        )}
        {panel === "checksums" && (
          <ChecksumsPanel
            data={editor.data}
            selection={sel ? { start: sel.start, length: sel.length } : undefined}
          />
        )}
      </aside>
    </section>
  );
}
