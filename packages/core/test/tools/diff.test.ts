import { describe, expect, it } from "vitest";
import { diffBuffers, nextRange } from "../../src/tools/diff";

const b = (...v: number[]) => Uint8Array.from(v);

describe("diffBuffers", () => {
  it("reports identical buffers", () => {
    expect(diffBuffers(b(1, 2, 3), b(1, 2, 3))).toEqual({
      identical: true,
      ranges: [],
      differingBytes: 0,
      lengthDiff: 0,
    });
    expect(diffBuffers(new Uint8Array(), new Uint8Array()).identical).toBe(true);
  });

  it("merges adjacent differing bytes into ranges", () => {
    const d = diffBuffers(b(1, 2, 3, 4, 5), b(1, 9, 9, 4, 8));
    expect(d.ranges).toEqual([
      { start: 1, length: 2 },
      { start: 4, length: 1 },
    ]);
    expect(d.differingBytes).toBe(3);
    expect(d.identical).toBe(false);
  });

  it("counts the part beyond the shorter buffer as different", () => {
    const d = diffBuffers(b(1, 2, 3, 4), b(1, 2));
    expect(d.ranges).toEqual([{ start: 2, length: 2 }]);
    expect(d.lengthDiff).toBe(2);
    expect(diffBuffers(b(1), b(1, 7, 7)).lengthDiff).toBe(-2);
    expect(diffBuffers(b(1, 5), b(1, 2, 7)).ranges).toEqual([{ start: 1, length: 2 }]); // difference runs into the tail
  });

  it("is fast on 8 MiB", () => {
    const a = new Uint8Array(8 * 1024 * 1024);
    const c = new Uint8Array(a);
    c[5_000_000] = 1;
    const t = performance.now();
    const d = diffBuffers(a, c);
    expect(performance.now() - t).toBeLessThan(500);
    expect(d.ranges).toEqual([{ start: 5_000_000, length: 1 }]);
  });
});

describe("nextRange", () => {
  const ranges = [
    { start: 10, length: 2 },
    { start: 50, length: 1 },
    { start: 90, length: 4 },
  ];

  it("moves forward and backward and wraps around", () => {
    expect(nextRange(ranges, 0, 1)).toEqual(ranges[0]);
    expect(nextRange(ranges, 10, 1)).toEqual(ranges[1]);
    expect(nextRange(ranges, 90, 1)).toEqual(ranges[0]); // wraps
    expect(nextRange(ranges, 60, -1)).toEqual(ranges[1]);
    expect(nextRange(ranges, 10, -1)).toEqual(ranges[2]); // wraps
    expect(nextRange([], 0, 1)).toBeUndefined();
  });
});
