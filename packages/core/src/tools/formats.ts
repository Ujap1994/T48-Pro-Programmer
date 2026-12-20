/** Intel HEX, Motorola S-record and raw binary images. Pure TypeScript. */

export type ImageFormat = "bin" | "ihex" | "srec";

export class FormatError extends Error {
  constructor(
    message: string,
    public readonly line?: number,
  ) {
    super(line === undefined ? message : `Line ${line}: ${message}`);
    this.name = "FormatError";
  }
}

const MAX_SPAN = 256 * 1024 * 1024;
const text = (bytes: Uint8Array): string => new TextDecoder("latin1").decode(bytes);
const hexByte = (n: number): string => (n & 0xff).toString(16).toUpperCase().padStart(2, "0");

export function detectFormat(bytes: Uint8Array): ImageFormat {
  const head = text(bytes.subarray(0, 200))
    .replace(/^\uFEFF/, "")
    .trimStart();
  const first = head.split(/\r\n|\r|\n/, 1)[0] ?? "";
  if (/^:[0-9A-Fa-f]{10,}\s*$/.test(first)) return "ihex";
  if (/^S[0-9][0-9A-Fa-f]{6,}\s*$/.test(first)) return "srec";
  return "bin";
}

interface Chunk {
  address: number;
  bytes: number[];
  line: number;
}

function parseHexPairs(digits: string, line: number): number[] {
  if (digits.length % 2 !== 0 || /[^0-9A-Fa-f]/.test(digits)) {
    throw new FormatError(
      "The record has an odd number of hex digits or a non-hex character.",
      line,
    );
  }
  const out: number[] = [];
  for (let i = 0; i < digits.length; i += 2) out.push(parseInt(digits.slice(i, i + 2), 16));
  return out;
}

function assemble(chunks: Chunk[], fill: number): { data: Uint8Array; start: number } {
  if (chunks.length === 0) return { data: new Uint8Array(), start: 0 };
  const sorted = [...chunks].sort((a, b) => a.address - b.address);
  for (let i = 1; i < sorted.length; i++) {
    const previous = sorted[i - 1]!;
    if (previous.address + previous.bytes.length > sorted[i]!.address) {
      throw new FormatError("The records overlap.", sorted[i]!.line);
    }
  }
  const start = sorted[0]!.address;
  const last = sorted[sorted.length - 1]!;
  const span = last.address + last.bytes.length - start;
  if (span > MAX_SPAN) throw new FormatError("The address range is too large to load.");
  const data = new Uint8Array(span).fill(fill);
  for (const c of chunks) data.set(c.bytes, c.address - start);
  return { data, start };
}

function decodeIhex(source: string, fill: number): { data: Uint8Array; start: number } {
  const chunks: Chunk[] = [];
  let base = 0;
  let ended = false;
  const lines = source.split(/\r\n|\r|\n/);
  lines.forEach((raw, index) => {
    const line = index + 1;
    const t = raw.trim();
    if (t === "") return;
    if (ended) throw new FormatError("Data after the end record.", line);
    if (!t.startsWith(":")) throw new FormatError('A record must start with ":".', line);
    const b = parseHexPairs(t.slice(1), line);
    if (b.length < 5 || b.length !== b[0]! + 5)
      throw new FormatError("The record length does not match its byte count.", line);
    if (b.reduce((s, x) => s + x, 0) & 0xff) throw new FormatError("Checksum mismatch.", line);
    const type = b[3]!;
    const payload = b.slice(4, 4 + b[0]!);
    const address = (b[1]! << 8) | b[2]!;
    if (type === 0) chunks.push({ address: base + address, bytes: payload, line });
    else if (type === 1) ended = true;
    else if (type === 2 && payload.length === 2) base = ((payload[0]! << 8) | payload[1]!) * 16;
    else if (type === 4 && payload.length === 2) base = ((payload[0]! << 8) | payload[1]!) * 65536;
    else if (type !== 3 && type !== 5)
      throw new FormatError(`Unknown record type ${hexByte(type)}.`, line);
  });
  if (!ended) throw new FormatError("The file has no end record.");
  return assemble(chunks, fill);
}

function decodeSrec(source: string, fill: number): { data: Uint8Array; start: number } {
  const chunks: Chunk[] = [];
  const addressBytes: Record<string, number> = { "1": 2, "2": 3, "3": 4 };
  let ended = false;
  let dataRecords = 0;
  let declaredCount: number | undefined;
  source.split(/\r\n|\r|\n/).forEach((raw, index) => {
    const line = index + 1;
    const t = raw.trim();
    if (t === "") return;
    if (ended) throw new FormatError("Data after the end record.", line);
    if (!/^S[0-9]/.test(t))
      throw new FormatError('A record must start with "S" and a digit.', line);
    const kind = t[1]!;
    const b = parseHexPairs(t.slice(2), line);
    if (b.length < 3 || b.length !== b[0]! + 1)
      throw new FormatError("The record length does not match its byte count.", line);
    const sum = b.slice(0, -1).reduce((s, x) => s + x, 0);
    if ((~sum & 0xff) !== b[b.length - 1]) throw new FormatError("Checksum mismatch.", line);
    if (kind in addressBytes) {
      const n = addressBytes[kind]!;
      let address = 0;
      for (let i = 0; i < n; i++) address = address * 256 + b[1 + i]!;
      chunks.push({ address, bytes: b.slice(1 + n, -1), line });
      dataRecords++;
    } else if (kind === "5" || kind === "6") {
      declaredCount = b.slice(1, -1).reduce((s, x) => s * 256 + x, 0);
    } else if (kind === "7" || kind === "8" || kind === "9") {
      ended = true;
    } else if (kind !== "0") {
      throw new FormatError(`Unknown record type S${kind}.`, line);
    }
  });
  if (!ended) throw new FormatError("The file has no end record.");
  if (declaredCount !== undefined && declaredCount !== dataRecords) {
    throw new FormatError(
      `The record count says ${declaredCount} but the file has ${dataRecords} data records.`,
    );
  }
  return assemble(chunks, fill);
}

export function decodeImage(
  bytes: Uint8Array,
  o: { fill?: number; format?: ImageFormat } = {},
): { format: ImageFormat; data: Uint8Array; start: number } {
  const format = o.format ?? detectFormat(bytes);
  const fill = o.fill ?? 0xff;
  if (format === "bin") return { format, data: bytes, start: 0 };
  const source = text(bytes).replace(/^\uFEFF/, "");
  return { format, ...(format === "ihex" ? decodeIhex(source, fill) : decodeSrec(source, fill)) };
}

function ihexRecord(type: number, address: number, payload: number[]): string {
  const body = [payload.length, address >> 8, address & 0xff, type, ...payload];
  const checksum = (0x100 - (body.reduce((s, x) => s + x, 0) & 0xff)) & 0xff;
  return `:${[...body, checksum].map(hexByte).join("")}`;
}

function srecRecord(
  kind: number,
  addressBytes: number,
  address: number,
  payload: number[],
): string {
  const addr: number[] = [];
  for (let i = addressBytes - 1; i >= 0; i--) addr.push(Math.floor(address / 256 ** i) & 0xff);
  const body = [addr.length + payload.length + 1, ...addr, ...payload];
  const checksum = ~body.reduce((s, x) => s + x, 0) & 0xff;
  return `S${kind}${[...body, checksum].map(hexByte).join("")}`;
}

export function encodeImage(
  data: Uint8Array,
  format: ImageFormat,
  o: { start?: number; bytesPerLine?: number } = {},
): Uint8Array {
  if (format === "bin") return data;
  const start = o.start ?? 0;
  const per = o.bytesPerLine ?? 16;
  if (start < 0 || start + data.length > 2 ** 32)
    throw new FormatError("The address range does not fit in 32 bits.");
  const lines: string[] = [];
  if (format === "ihex") {
    let upper = 0;
    for (let offset = 0; offset < data.length;) {
      const address = start + offset;
      if (address >>> 16 !== upper) {
        upper = address >>> 16;
        lines.push(ihexRecord(4, 0, [upper >> 8, upper & 0xff]));
      }
      const room = 0x10000 - (address & 0xffff);
      const n = Math.min(per, room, data.length - offset);
      lines.push(ihexRecord(0, address & 0xffff, Array.from(data.subarray(offset, offset + n))));
      offset += n;
    }
    lines.push(":00000001FF");
  } else {
    const last = start + Math.max(data.length, 1) - 1;
    const width = last <= 0xffff ? 2 : last <= 0xffffff ? 3 : 4;
    const kind = width - 1; // S1, S2, S3
    lines.push(srecRecord(0, 2, 0, Array.from(new TextEncoder().encode("T48"))));
    let count = 0;
    for (let offset = 0; offset < data.length; offset += per) {
      lines.push(
        srecRecord(kind, width, start + offset, Array.from(data.subarray(offset, offset + per))),
      );
      count++;
    }
    if (count <= 0xffff) lines.push(srecRecord(5, 2, count, []));
    lines.push(srecRecord(10 - kind, width, 0, []));
  }
  return new TextEncoder().encode(lines.join("\n") + "\n");
}
