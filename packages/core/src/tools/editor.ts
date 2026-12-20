/** Model of the hex editor: edits with undo/redo, bookmarks, and search/replace. Pure TypeScript. */
import { CalcError, asciiToBytes } from "./numbers";

export class SearchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SearchError";
  }
}

interface Edit {
  offset: number;
  before: Uint8Array;
  after: Uint8Array;
}

const DEFAULT_HISTORY_LIMIT = 256 * 1024 * 1024;

/**
 * A byte buffer of fixed length with undo/redo. The history stores only the
 * changed bytes of every edit, so even a very long editing session stays small.
 */
export class HexEditor {
  /** Changes with every edit, undo and redo; views redraw when it changes. */
  version = 0;
  private undoStack: Edit[][] = [];
  private redoStack: Edit[][] = [];
  private savedDepth: number | null = 0;
  private _historyBytes = 0;
  private _bookmarks: number[] = [];

  constructor(
    readonly data: Uint8Array,
    private readonly historyLimit = DEFAULT_HISTORY_LIMIT,
  ) {}

  get dirty(): boolean {
    return this.savedDepth !== this.undoStack.length;
  }

  get undoDepth(): number {
    return this.undoStack.length;
  }

  /** Bytes held by the undo and redo history (before + after of every edit). */
  get historyBytes(): number {
    return this._historyBytes;
  }

  get bookmarks(): readonly number[] {
    return this._bookmarks;
  }

  markSaved(): void {
    this.savedDepth = this.undoStack.length;
  }

  setByte(offset: number, value: number, o: { merge?: boolean } = {}): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff)
      throw new RangeError("A byte must be between 0 and 255.");
    this.writeGroup([{ offset, bytes: Uint8Array.of(value) }], o.merge === true);
  }

  write(offset: number, bytes: Uint8Array): void {
    this.writeGroup([{ offset, bytes }], false);
  }

  fill(start: number, length: number, pattern: Uint8Array): void {
    if (pattern.length === 0) throw new RangeError("The fill pattern is empty.");
    this.check(start, length);
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) bytes[i] = pattern[i % pattern.length]!;
    this.writeGroup([{ offset: start, bytes }], false);
  }

  /** Several writes as one undo step (used by replace-all). */
  writeGroup(writes: { offset: number; bytes: Uint8Array }[], merge: boolean): void {
    for (const w of writes) this.check(w.offset, w.bytes.length);
    const group: Edit[] = [];
    for (const w of writes) {
      const before = this.data.slice(w.offset, w.offset + w.bytes.length);
      if (before.every((b, i) => b === w.bytes[i])) continue;
      group.push({ offset: w.offset, before, after: Uint8Array.from(w.bytes) });
    }
    if (group.length === 0) return;
    for (const e of group) this.data.set(e.after, e.offset);
    const last = this.undoStack[this.undoStack.length - 1];
    const sameByte =
      merge &&
      !this.redoStack.length &&
      group.length === 1 &&
      last?.length === 1 &&
      last[0]!.offset === group[0]!.offset &&
      last[0]!.after.length === 1 &&
      group[0]!.after.length === 1;
    if (sameByte && this.savedDepth !== this.undoStack.length) {
      last![0]!.after = group[0]!.after;
    } else {
      this.clearRedo();
      if (this.savedDepth !== null && this.savedDepth > this.undoStack.length)
        this.savedDepth = null;
      this.undoStack.push(group);
      this._historyBytes += group.reduce((s, e) => s + e.before.length + e.after.length, 0);
      this.trimHistory();
    }
    this.version++;
  }

  undo(): boolean {
    const group = this.undoStack.pop();
    if (!group) return false;
    for (let i = group.length - 1; i >= 0; i--) this.data.set(group[i]!.before, group[i]!.offset);
    this.redoStack.push(group);
    this.version++;
    return true;
  }

  redo(): boolean {
    const group = this.redoStack.pop();
    if (!group) return false;
    for (const e of group) this.data.set(e.after, e.offset);
    this.undoStack.push(group);
    this.version++;
    return true;
  }

  toggleBookmark(offset: number): void {
    this.check(offset, 1);
    const at = this._bookmarks.indexOf(offset);
    if (at >= 0) this._bookmarks.splice(at, 1);
    else this._bookmarks = [...this._bookmarks, offset].sort((a, b) => a - b);
    this.version++;
  }

  private check(offset: number, length: number): void {
    if (
      !Number.isInteger(offset) ||
      !Number.isInteger(length) ||
      offset < 0 ||
      length < 0 ||
      offset + length > this.data.length
    ) {
      throw new RangeError(
        `The range ${offset}..${offset + length} is outside the buffer (${this.data.length} bytes).`,
      );
    }
  }

  private clearRedo(): void {
    for (const group of this.redoStack)
      this._historyBytes -= group.reduce((s, e) => s + e.before.length + e.after.length, 0);
    this.redoStack = [];
  }

  private trimHistory(): void {
    while (this._historyBytes > this.historyLimit && this.undoStack.length > 1) {
      const oldest = this.undoStack.shift()!;
      this._historyBytes -= oldest.reduce((s, e) => s + e.before.length + e.after.length, 0);
      if (this.savedDepth !== null)
        this.savedDepth = this.savedDepth > 0 ? this.savedDepth - 1 : null;
    }
  }
}

export interface Pattern {
  bytes: Uint8Array;
  /** `0xFF` where a byte must match, `0x00` for a wildcard. */
  mask: Uint8Array;
}

export function parseSearch(query: string, mode: "hex" | "ascii"): Pattern {
  if (mode === "ascii") {
    if (query === "") throw new SearchError("Enter something to search for.");
    try {
      const bytes = asciiToBytes(query);
      return { bytes, mask: new Uint8Array(bytes.length).fill(0xff) };
    } catch (e) {
      throw new SearchError(e instanceof CalcError ? e.message : "Invalid text.");
    }
  }
  const compact = query.replace(/\s+/g, "");
  if (compact === "") throw new SearchError("Enter hexadecimal bytes, for example DE AD ?? EF.");
  if (compact.length % 2 !== 0) throw new SearchError("Hexadecimal bytes need two digits each.");
  const bytes: number[] = [];
  const mask: number[] = [];
  for (let i = 0; i < compact.length; i += 2) {
    const pair = compact.slice(i, i + 2);
    if (pair === "??") {
      bytes.push(0);
      mask.push(0);
    } else if (/^[0-9a-fA-F]{2}$/.test(pair)) {
      bytes.push(parseInt(pair, 16));
      mask.push(0xff);
    } else {
      throw new SearchError(`"${pair}" is not a hexadecimal byte or ??.`);
    }
  }
  return { bytes: Uint8Array.from(bytes), mask: Uint8Array.from(mask) };
}

function matchesAt(data: Uint8Array, p: Pattern, at: number): boolean {
  for (let j = 0; j < p.bytes.length; j++)
    if (((data[at + j]! ^ p.bytes[j]!) & p.mask[j]!) !== 0) return false;
  return true;
}

/** First match with a start in [from, last]; uses the native byte scan on the first fixed byte. */
function scanForward(data: Uint8Array, p: Pattern, from: number, last: number): number {
  const anchor = p.mask.findIndex((m) => m === 0xff);
  let i = Math.max(from, 0);
  while (i <= last) {
    if (anchor < 0) return i;
    const hit = data.indexOf(p.bytes[anchor]!, i + anchor);
    if (hit < 0 || hit - anchor > last) return -1;
    const start = hit - anchor;
    if (matchesAt(data, p, start)) return start;
    i = start + 1;
  }
  return -1;
}

function scanBackward(data: Uint8Array, p: Pattern, before: number): number {
  for (let i = Math.min(before - 1, data.length - p.bytes.length); i >= 0; i--)
    if (matchesAt(data, p, i)) return i;
  return -1;
}

/** Forward: first match at or after `from`. Backward: last match before `from`. Wraps around; -1 if none. */
export function findNext(data: Uint8Array, p: Pattern, from: number, direction: 1 | -1): number {
  const last = data.length - p.bytes.length;
  if (p.bytes.length === 0 || last < 0) return -1;
  if (direction === 1) {
    const hit = scanForward(data, p, from, last);
    return hit >= 0 ? hit : scanForward(data, p, 0, Math.min(from - 1, last));
  }
  const hit = scanBackward(data, p, from);
  return hit >= 0 ? hit : scanBackward(data, p, data.length - p.bytes.length + 1);
}

/** All non-overlapping matches, in order. */
export function findAll(data: Uint8Array, p: Pattern, limit = Infinity): number[] {
  const out: number[] = [];
  const last = data.length - p.bytes.length;
  for (let from = 0; p.bytes.length > 0 && from <= last && out.length < limit;) {
    const hit = scanForward(data, p, from, last);
    if (hit < 0) break;
    out.push(hit);
    from = hit + p.bytes.length;
  }
  return out;
}

/** Replaces every match with `replacement` of the SAME length, as one undo step; returns the count. */
export function replaceAll(editor: HexEditor, find: Pattern, replacement: Uint8Array): number {
  if (replacement.length !== find.bytes.length) {
    throw new SearchError(
      "The replacement must have the same length as the search pattern: the buffer length never changes.",
    );
  }
  const hits = findAll(editor.data, find);
  if (hits.length === 0) return 0;
  editor.writeGroup(
    hits.map((offset) => ({ offset, bytes: replacement })),
    false,
  );
  return hits.length;
}
