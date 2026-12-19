/** Recorded USB traffic: the fixture format for replay tests (`t48-trace/1`). */

export interface TraceEntry {
  i: number;
  dir: "out" | "in";
  /** USB endpoint address as on the wire (0x01, 0x81, 0x82). */
  ep: number;
  /** Payload as lower-case hex without separators. */
  hex: string;
}

export interface TraceHeader {
  format: "t48-trace/1";
  source: string;
  firmware?: string;
  sanitized: boolean;
  note?: string;
}

export interface Trace {
  header: TraceHeader;
  entries: TraceEntry[];
}

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");
const TRANSFER = /(Read|Write) (\d+) bytes on endpoint 0x([0-9A-Fa-f]{2})/;
const BYTES_PER_LINE = 16;
const HEX_COLUMNS = BYTES_PER_LINE * 3;

/**
 * Parses the USB trace output of a minipro build with `-DDEBUG_USB`.
 * Colour codes, progress text and other prose around the transfers are ignored.
 */
export function parseMiniproLog(raw: string): TraceEntry[] {
  const lines = raw.replace(ANSI, "").split(/\r?\n/);
  const entries: TraceEntry[] = [];
  for (let at = 0; at < lines.length; at++) {
    const match = TRANSFER.exec(lines[at] ?? "");
    if (!match) continue;
    const size = Number(match[2]);
    const bytes: string[] = [];
    for (let line = at + 1; bytes.length < size; line++) {
      const text = lines[line];
      if (text === undefined) throw new Error(`Trace ends inside the transfer at line ${at + 1}.`);
      const tokens = text.slice(0, HEX_COLUMNS).trim().split(/\s+/).filter(Boolean);
      bytes.push(...tokens.slice(0, size - bytes.length));
    }
    entries.push({
      i: entries.length,
      dir: match[1] === "Write" ? "out" : "in",
      ep: parseInt(match[3] ?? "", 16),
      hex: bytes.join("").toLowerCase(),
    });
  }
  return entries;
}

const VERSION_REQUEST = "0000000000";
const VERSION_RESPONSE_BYTES = 63;
const VERSION_ENDPOINT = 0x81;
/** Device code (8 bytes) and serial number (24 bytes) inside the version response. */
const IDENTIFIER_START = 24;
const IDENTIFIER_END = 56;

/** Removes the programmer's device code and serial number from a trace. */
export function sanitizeTrace(entries: readonly TraceEntry[]): TraceEntry[] {
  return entries.map((entry, index) => {
    const isVersionResponse =
      entry.dir === "in" &&
      entry.ep === VERSION_ENDPOINT &&
      entry.hex.length === VERSION_RESPONSE_BYTES * 2 &&
      entries[index - 1]?.dir === "out" &&
      entries[index - 1]?.hex === VERSION_REQUEST;
    if (!isVersionResponse) return { ...entry };
    const hex =
      entry.hex.slice(0, IDENTIFIER_START * 2) +
      "00".repeat(IDENTIFIER_END - IDENTIFIER_START) +
      entry.hex.slice(IDENTIFIER_END * 2);
    return { ...entry, hex };
  });
}

export function serializeTrace(header: TraceHeader, entries: readonly TraceEntry[]): string {
  return [header, ...entries].map((line) => JSON.stringify(line)).join("\n") + "\n";
}

export function parseTrace(text: string): Trace {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const header = JSON.parse(lines[0] ?? "null") as TraceHeader | null;
  if (!header || header.format !== "t48-trace/1") {
    throw new Error(`Unsupported trace format: ${String(header?.format)}`);
  }
  const entries = lines.slice(1).map((line) => JSON.parse(line) as TraceEntry);
  return { header, entries };
}
