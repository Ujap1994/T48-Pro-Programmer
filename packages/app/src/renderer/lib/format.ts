const UNITS = ["B", "KiB", "MiB", "GiB"] as const;

/** 8192 -> "8 KiB", 1536 -> "1.5 KiB". */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return `${text} ${UNITS[unit]}`;
}

export function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.floor((done / total) * 100)));
}

export interface HexRow {
  offset: string;
  hex: string[];
  ascii: string;
}

export const HEX_BYTES_PER_ROW = 16;

export function formatHexRow(
  data: Uint8Array,
  offset: number,
  bytesPerRow = HEX_BYTES_PER_ROW,
): HexRow {
  const bytes = Array.from(data.subarray(offset, offset + bytesPerRow));
  return {
    offset: offset.toString(16).padStart(8, "0"),
    hex: bytes.map((b) => b.toString(16).padStart(2, "0")),
    ascii: bytes.map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : ".")).join(""),
  };
}

/** Which rows of a long list must exist in the DOM for the current scroll position. */
export function visibleRows(view: {
  scrollTop: number;
  rowHeight: number;
  viewportHeight: number;
  totalRows: number;
  overscan: number;
}): { first: number; last: number } {
  const first = Math.max(0, Math.floor(view.scrollTop / view.rowHeight) - view.overscan);
  const last = Math.min(
    view.totalRows,
    Math.ceil((view.scrollTop + view.viewportHeight) / view.rowHeight) + view.overscan,
  );
  return { first, last };
}
