/** Pure helpers for the interactive hex editor view. */

export type NavKey =
  "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "PageUp" | "PageDown" | "Home" | "End";

const PAGE_ROWS = 16;

/** The new byte value after typing hex digit `key` into the high (0) or low (1) nibble. */
export function typeNibble(current: number, nibble: 0 | 1, key: string): number | undefined {
  if (!/^[0-9a-fA-F]$/.test(key)) return undefined;
  const digit = parseInt(key, 16);
  return nibble === 0 ? (digit << 4) | (current & 0x0f) : (current & 0xf0) | digit;
}

/** The byte for a printable key in ASCII mode (Latin-1 only). */
export function asciiKey(key: string): number | undefined {
  if (key.length !== 1) return undefined;
  const code = key.charCodeAt(0);
  return code >= 0x20 && code <= 0xff && code !== 0x7f ? code : undefined;
}

export function selectionRange(
  anchor: number,
  cursor: number,
): { start: number; end: number; length: number } {
  const start = Math.min(anchor, cursor);
  const end = Math.max(anchor, cursor);
  return { start, end, length: end - start + 1 };
}

/** Where the cursor goes for a navigation key; it never leaves the buffer. */
export function nextCursor(
  offset: number,
  key: NavKey,
  length: number,
  bytesPerRow: number,
): number {
  if (length <= 0) return 0;
  const last = length - 1;
  const clamp = (n: number): number => Math.min(last, Math.max(0, n));
  const rowStart = offset - (offset % bytesPerRow);
  switch (key) {
    case "ArrowLeft":
      return clamp(offset - 1);
    case "ArrowRight":
      return clamp(offset + 1);
    case "ArrowUp":
      return offset - bytesPerRow < 0 ? offset : offset - bytesPerRow;
    case "ArrowDown":
      return clamp(offset + bytesPerRow);
    case "PageUp":
      return clamp(offset - PAGE_ROWS * bytesPerRow);
    case "PageDown":
      return clamp(offset + PAGE_ROWS * bytesPerRow);
    case "Home":
      return rowStart;
    case "End":
      return clamp(rowStart + bytesPerRow - 1);
  }
}
