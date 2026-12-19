import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  parseMiniproLog,
  parseTrace,
  sanitizeTrace,
  serializeTrace,
  type TraceEntry,
} from "../../src/transport/trace";

const ESC = "\x1b";

describe("parseMiniproLog", () => {
  it("parses transfers, ignoring colour codes, progress text and prose", () => {
    const raw = [
      `${ESC}[33mWrite 5 bytes on endpoint 0x01 ${ESC}[0m `,
      `${ESC}[36m00 ${ESC}[0m${ESC}[36m00 ${ESC}[0m${ESC}[36m00 ${ESC}[0m${ESC}[36m00 ${ESC}[0m${ESC}[36m00 ${ESC}[0m` +
        "   ".repeat(11) +
        "  .....",
      "",
      "Found T48 00.1.35 (0x123)",
      `Reading Code...   0%${ESC}[KWrite 8 bytes on endpoint 0x01`,
      "0D 00 80 00 00 00 00 00" + "   ".repeat(8) + "  ........",
      "Read 20 bytes on endpoint 0x82",
      "41 42 43 44 45 46 47 48 49 4A 4B 4C 4D 4E 4F 50   ABCDEFGHIJKLMNOP",
      "51 52 53 54" + "   ".repeat(12) + "  QRST",
      "",
    ].join("\n");

    expect(parseMiniproLog(raw)).toEqual([
      { i: 0, dir: "out", ep: 0x01, hex: "0000000000" },
      { i: 1, dir: "out", ep: 0x01, hex: "0d00800000000000" },
      { i: 2, dir: "in", ep: 0x82, hex: "4142434445464748494a4b4c4d4e4f5051525354" },
    ]);
  });
});

describe("sanitizeTrace", () => {
  const version = (fill: number): TraceEntry => ({
    i: 1,
    dir: "in",
    ep: 0x81,
    hex: Array.from({ length: 63 }, (_, n) =>
      (n >= 8 && n < 56 ? fill : n).toString(16).padStart(2, "0"),
    ).join(""),
  });
  const request: TraceEntry = { i: 0, dir: "out", ep: 0x01, hex: "0000000000" };

  it("zeroes device code and serial (offsets 24..55) of the version response only", () => {
    const [, out] = sanitizeTrace([request, version(0x41)]);
    const bytes = Buffer.from(out!.hex, "hex");
    expect([...bytes.subarray(8, 24)]).toEqual(new Array(16).fill(0x41)); // date stays
    expect([...bytes.subarray(24, 56)]).toEqual(new Array(32).fill(0)); // identifiers gone
    expect(bytes.length).toBe(63);
    expect(bytes[56]).toBe(56); // trailing bytes untouched
  });

  it("leaves unrelated transfers alone and does not mutate its input", () => {
    const input = [request, version(0x41)];
    const snapshot = JSON.stringify(input);
    const other: TraceEntry = { i: 2, dir: "in", ep: 0x82, hex: "ff".repeat(63) };
    expect(sanitizeTrace([...input, other])[2]).toEqual(other);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

describe("serializeTrace / parseTrace", () => {
  const header = {
    format: "t48-trace/1",
    source: "test",
    firmware: "0x123",
    sanitized: true,
  } as const;
  const entries: TraceEntry[] = [
    { i: 0, dir: "out", ep: 1, hex: "00" },
    { i: 1, dir: "in", ep: 129, hex: "01ff" },
  ];

  it("round-trips header and entries", () => {
    const parsed = parseTrace(serializeTrace(header, entries));
    expect(parsed.header).toEqual(header);
    expect(parsed.entries).toEqual(entries);
  });

  it("rejects a file with an unknown format header", () => {
    expect(() => parseTrace('{"format":"other/9"}\n')).toThrow(/format/i);
  });
});

describe("committed fixture read-24lc64.trace.jsonl", () => {
  const text = readFileSync(
    new URL("../fixtures/read-24lc64.trace.jsonl", import.meta.url),
    "utf8",
  );
  const { header, entries } = parseTrace(text);

  it("is marked sanitized and carries the firmware it was recorded with", () => {
    expect(header).toMatchObject({ sanitized: true, firmware: "0x123" });
  });

  it("has the recorded shape: 262 transfers starting with the version request", () => {
    expect(entries).toHaveLength(262);
    expect(entries[0]).toEqual({ i: 0, dir: "out", ep: 0x01, hex: "0000000000" });
    expect(entries.filter((e) => e.ep === 0x82 && e.dir === "in")).toHaveLength(64);
  });

  it("contains no device code or serial number (version response offsets 24..55 are zero)", () => {
    const version = Buffer.from(entries[1]!.hex, "hex");
    expect(version).toHaveLength(63);
    expect([...version.subarray(24, 56)].every((b) => b === 0)).toBe(true);
  });
});
