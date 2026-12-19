import { useRef, useState } from "react";
import { useT } from "../i18n/context";
import { HEX_BYTES_PER_ROW, formatHexRow, visibleRows } from "../lib/format";

const ROW_HEIGHT = 20;
const VIEWPORT_HEIGHT = 340;

/** Read-only hex view; only the rows in view are in the DOM, so large files stay fast. */
export function HexView({ data }: { data: Uint8Array | undefined }) {
  const t = useT();
  const [scrollTop, setScrollTop] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  if (!data || data.length === 0) {
    return <p className="muted empty-hex">{t("hex.empty")}</p>;
  }
  const totalRows = Math.ceil(data.length / HEX_BYTES_PER_ROW);
  const { first, last } = visibleRows({
    scrollTop,
    rowHeight: ROW_HEIGHT,
    viewportHeight: VIEWPORT_HEIGHT,
    totalRows,
    overscan: 8,
  });
  const rows = [];
  for (let row = first; row < last; row++) rows.push(formatHexRow(data, row * HEX_BYTES_PER_ROW));
  return (
    <div
      className="hex"
      ref={ref}
      style={{ height: VIEWPORT_HEIGHT }}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      role="region"
      aria-label={t("hex.rowLabel")}
      tabIndex={0}
    >
      <div style={{ height: totalRows * ROW_HEIGHT, position: "relative" }}>
        <div style={{ position: "absolute", top: first * ROW_HEIGHT, left: 0, right: 0 }}>
          {rows.map((row) => (
            <div className="hex-row" key={row.offset} style={{ height: ROW_HEIGHT }}>
              <span className="hex-offset">{row.offset}</span>
              <span className="hex-bytes">
                {row.hex.map((b, i) => (
                  <span key={i} className={b === "00" ? "zero" : b === "ff" ? "ff" : undefined}>
                    {b}
                  </span>
                ))}
              </span>
              <span className="hex-ascii">{row.ascii}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
