export interface DiffRange {
  start: number;
  length: number;
}

export interface DiffResult {
  identical: boolean;
  ranges: DiffRange[];
  differingBytes: number;
  /** `a.length - b.length` */
  lengthDiff: number;
}

/** Compares two buffers byte by byte; bytes beyond the shorter buffer count as different. */
export function diffBuffers(a: Uint8Array, b: Uint8Array): DiffResult {
  const common = Math.min(a.length, b.length);
  const longest = Math.max(a.length, b.length);
  const ranges: DiffRange[] = [];
  let open = -1;
  for (let i = 0; i < common; i++) {
    if (a[i] !== b[i]) {
      if (open < 0) open = i;
    } else if (open >= 0) {
      ranges.push({ start: open, length: i - open });
      open = -1;
    }
  }
  if (longest > common) {
    if (open < 0) open = common;
    ranges.push({ start: open, length: longest - open });
  } else if (open >= 0) {
    ranges.push({ start: open, length: common - open });
  }
  return {
    identical: ranges.length === 0,
    ranges,
    differingBytes: ranges.reduce((sum, r) => sum + r.length, 0),
    lengthDiff: a.length - b.length,
  };
}

/** The range after (`1`) or before (`-1`) `from`, wrapping around at the ends. */
export function nextRange(
  ranges: readonly DiffRange[],
  from: number,
  direction: 1 | -1,
): DiffRange | undefined {
  if (ranges.length === 0) return undefined;
  if (direction === 1) return ranges.find((r) => r.start > from) ?? ranges[0];
  return [...ranges].reverse().find((r) => r.start < from) ?? ranges[ranges.length - 1];
}
