import { describe, expect, it } from "vitest";
import {
  HexEditor,
  SearchError,
  findAll,
  findNext,
  parseSearch,
  replaceAll,
} from "../../src/tools/editor";

const b = (...v: number[]) => Uint8Array.from(v);

describe("HexEditor", () => {
  it("edits bytes and restores them exactly with undo and redo", () => {
    const e = new HexEditor(b(1, 2, 3, 4));
    e.setByte(1, 0xaa);
    e.write(2, b(0xbb, 0xcc));
    expect([...e.data]).toEqual([1, 0xaa, 0xbb, 0xcc]);
    expect(e.undo()).toBe(true);
    expect([...e.data]).toEqual([1, 0xaa, 3, 4]);
    expect(e.undo()).toBe(true);
    expect([...e.data]).toEqual([1, 2, 3, 4]);
    expect(e.undo()).toBe(false);
    expect(e.redo()).toBe(true);
    expect(e.redo()).toBe(true);
    expect([...e.data]).toEqual([1, 0xaa, 0xbb, 0xcc]);
    expect(e.redo()).toBe(false);
  });

  it("tracks the modified state against the last save", () => {
    const e = new HexEditor(b(1, 2, 3));
    expect(e.dirty).toBe(false);
    e.setByte(0, 9);
    expect(e.dirty).toBe(true);
    e.undo();
    expect(e.dirty).toBe(false);
    e.setByte(0, 9);
    e.markSaved();
    expect(e.dirty).toBe(false);
    e.setByte(1, 9);
    e.undo();
    expect(e.dirty).toBe(false);
    e.undo(); // goes behind the saved state
    expect(e.dirty).toBe(true);
    e.redo();
    expect(e.dirty).toBe(false);
  });

  it("a new edit discards the redo history", () => {
    const e = new HexEditor(b(1, 2));
    e.setByte(0, 5);
    e.undo();
    e.setByte(1, 6);
    expect(e.redo()).toBe(false);
  });

  it("changes nothing for an edit that does not change the value", () => {
    const e = new HexEditor(b(1, 2));
    e.setByte(0, 1);
    expect(e.dirty).toBe(false);
    expect(e.undo()).toBe(false);
  });

  it("merges consecutive edits of the same byte into one undo step on request", () => {
    const e = new HexEditor(b(0));
    e.setByte(0, 0xa0);
    e.setByte(0, 0xab, { merge: true });
    e.undo();
    expect(e.data[0]).toBe(0);
    expect(e.undo()).toBe(false);
  });

  it("fills a range with a repeating pattern", () => {
    const e = new HexEditor(new Uint8Array(8));
    e.fill(1, 5, b(0xaa, 0xbb));
    expect([...e.data]).toEqual([0, 0xaa, 0xbb, 0xaa, 0xbb, 0xaa, 0, 0]);
    e.undo();
    expect([...e.data]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("refuses edits outside the buffer and never changes its length", () => {
    const e = new HexEditor(b(1, 2, 3));
    expect(() => e.setByte(3, 1)).toThrow(RangeError);
    expect(() => e.setByte(-1, 1)).toThrow(RangeError);
    expect(() => e.write(2, b(1, 2))).toThrow(RangeError);
    expect(() => e.fill(0, 4, b(1))).toThrow(RangeError);
    expect(() => e.setByte(0, 256)).toThrow(RangeError);
    expect([...e.data]).toEqual([1, 2, 3]);
    expect(e.data).toHaveLength(3);
  });

  it("keeps the history small: only the changed bytes are stored", () => {
    const e = new HexEditor(new Uint8Array(1024 * 1024));
    for (let i = 0; i < 100_000; i++) e.setByte(i, 1 + (i % 250));
    expect(e.undoDepth).toBe(100_000);
    expect(e.historyBytes).toBeLessThanOrEqual(200_000); // before + after, one byte each
  });

  it("toggles bookmarks and keeps them sorted", () => {
    const e = new HexEditor(new Uint8Array(100));
    e.toggleBookmark(50);
    e.toggleBookmark(10);
    expect(e.bookmarks).toEqual([10, 50]);
    e.toggleBookmark(50);
    expect(e.bookmarks).toEqual([10]);
    expect(() => e.toggleBookmark(100)).toThrow(RangeError);
  });

  it("bumps its version on every change so views know when to redraw", () => {
    const e = new HexEditor(b(1, 2));
    const v = e.version;
    e.setByte(0, 5);
    expect(e.version).toBeGreaterThan(v);
    const v2 = e.version;
    e.undo();
    expect(e.version).toBeGreaterThan(v2);
  });
});

describe("search", () => {
  it("parses hex queries with wildcards and ASCII queries", () => {
    const hex = parseSearch("DE AD ?? EF", "hex");
    expect([...hex.bytes]).toEqual([0xde, 0xad, 0, 0xef]);
    expect([...hex.mask]).toEqual([0xff, 0xff, 0, 0xff]);
    expect([...parseSearch("deadbeef", "hex").bytes]).toEqual([0xde, 0xad, 0xbe, 0xef]);
    expect([...parseSearch("Hi", "ascii").bytes]).toEqual([0x48, 0x69]);
    expect([...parseSearch("é", "ascii").bytes]).toEqual([0xe9]);
  });

  it.each([
    ["", "hex"],
    ["DEA", "hex"],
    ["XY", "hex"],
    ["?", "hex"],
    ["", "ascii"],
    ["€", "ascii"],
  ] as const)("rejects the query %j (%s)", (query, mode) => {
    expect(() => parseSearch(query, mode)).toThrow(SearchError);
  });

  it("finds the next match with wildcards, wraps around, and reports absence", () => {
    const data = b(0, 0xde, 0xad, 0x01, 0xef, 0, 0xde, 0xad, 0x02, 0xef);
    const p = parseSearch("DE AD ?? EF", "hex");
    expect(findNext(data, p, 0, 1)).toBe(1);
    expect(findNext(data, p, 2, 1)).toBe(6);
    expect(findNext(data, p, 7, 1)).toBe(1); // wraps
    expect(findNext(data, p, 6, -1)).toBe(1);
    expect(findNext(data, p, 1, -1)).toBe(6); // wraps backwards
    expect(findNext(data, parseSearch("FF FF", "hex"), 0, 1)).toBe(-1);
  });

  it("finds all non-overlapping matches (with a limit)", () => {
    const data = b(1, 1, 1, 1, 2, 1, 1);
    expect(findAll(data, parseSearch("01 01", "hex"))).toEqual([0, 2, 5]);
    expect(findAll(data, parseSearch("01 01", "hex"), 2)).toEqual([0, 2]);
  });

  it("searches 8 MiB in under a second", () => {
    const data = new Uint8Array(8 * 1024 * 1024);
    data.set([1, 2, 3, 4], data.length - 4);
    const t = performance.now();
    expect(findNext(data, parseSearch("01 02 03 04", "hex"), 0, 1)).toBe(data.length - 4);
    expect(findAll(data, parseSearch("01 02 03 04", "hex"))).toEqual([data.length - 4]);
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it("replaces all matches of equal length as one undo step", () => {
    const e = new HexEditor(b(1, 2, 3, 1, 2, 9));
    expect(replaceAll(e, parseSearch("01 02", "hex"), b(0xaa, 0xbb))).toBe(2);
    expect([...e.data]).toEqual([0xaa, 0xbb, 3, 0xaa, 0xbb, 9]);
    e.undo();
    expect([...e.data]).toEqual([1, 2, 3, 1, 2, 9]);
    expect(e.undo()).toBe(false);
  });

  it("refuses a replacement of a different length and changes nothing", () => {
    const e = new HexEditor(b(1, 2, 3));
    expect(() => replaceAll(e, parseSearch("01 02", "hex"), b(9))).toThrow(SearchError);
    expect([...e.data]).toEqual([1, 2, 3]);
    expect(e.dirty).toBe(false);
  });
});
