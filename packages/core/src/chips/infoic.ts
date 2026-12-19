/**
 * Reads the chip database of the open-source minipro project (`infoic.xml`,
 * GPL-3.0-or-later) and keeps the devices valid for the T48.
 */

export interface RawChipRow {
  manufacturer: string;
  /** Comma-separated chip names; `NAME@PKG` entries are package variants. */
  names: string;
  type: number;
  protocolId: number;
  variant: number;
  readBuffer: number;
  writeBuffer: number;
  codeSize: number;
  dataSize: number;
  dataSize2: number;
  pageSize: number;
  pagesPerBlock: number;
  chipId: number;
  voltages: number;
  pulseDelay: number;
  flags: number;
  chipInfo: number;
  /** Raw 32-bit value including the supported-programmer flag bits. */
  pinMap: number;
  packageDetails: number;
  config: string | null;
}

const T48_SECTION = /<database\s+type="INFOIC2PLUS"\s*>([\s\S]*?)<\/database\s*>/;
const CUSTOM_BLOCK = /<custom\b[\s\S]*?<\/custom\s*>/g;
const MANUFACTURER = /<manufacturer\s+name="([^"]*)"\s*>([\s\S]*?)<\/manufacturer\s*>/g;
const DEVICE = /<ic\b([\s\S]*?)\/>/g;
const ATTRIBUTE = /(\w+)="([^"]*)"/g;

const PROGRAMMER_FLAGS = 0x70000000;
const T48_FLAG = 0x40000000;

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};
const decode = (text: string): string =>
  text.replace(/&(?:amp|lt|gt|quot|apos);/g, (e) => ENTITIES[e] ?? e);

/** Parses the T48 devices out of the minipro `infoic.xml` text. */
export function parseInfoic(xml: string): RawChipRow[] {
  const section = T48_SECTION.exec(xml)?.[1];
  if (section === undefined) throw new Error("infoic.xml has no INFOIC2PLUS database section.");
  const rows: RawChipRow[] = [];
  for (const maker of section.replace(CUSTOM_BLOCK, "").matchAll(MANUFACTURER)) {
    const manufacturer = decode(maker[1] ?? "");
    for (const device of (maker[2] ?? "").matchAll(DEVICE)) {
      const a = attributes(device[1] ?? "");
      const pinMap = number(a, "pin_map");
      const programmers = pinMap & PROGRAMMER_FLAGS;
      if (programmers !== 0 && (programmers & T48_FLAG) === 0) continue;
      rows.push({
        manufacturer,
        names: decode(a.name ?? ""),
        type: number(a, "type"),
        protocolId: number(a, "protocol_id"),
        variant: number(a, "variant"),
        readBuffer: number(a, "read_buffer_size"),
        writeBuffer: number(a, "write_buffer_size"),
        codeSize: number(a, "code_memory_size"),
        dataSize: number(a, "data_memory_size"),
        dataSize2: number(a, "data_memory2_size"),
        pageSize: number(a, "page_size"),
        pagesPerBlock: number(a, "pages_per_block"),
        chipId: number(a, "chip_id"),
        voltages: number(a, "voltages"),
        pulseDelay: number(a, "pulse_delay"),
        flags: number(a, "flags"),
        chipInfo: number(a, "chip_info"),
        pinMap,
        packageDetails: number(a, "package_details"),
        config: a.config === undefined || a.config === "NULL" ? null : decode(a.config),
      });
    }
  }
  return rows;
}

function attributes(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const m of text.matchAll(ATTRIBUTE)) result[m[1] ?? ""] = m[2] ?? "";
  return result;
}

/** Missing attributes count as 0; values are decimal or `0x` hex. */
function number(a: Record<string, string>, key: string): number {
  const value = a[key];
  if (value === undefined || value === "") return 0;
  const parsed = Number(value);
  if (Number.isNaN(parsed)) throw new Error(`Attribute ${key} is not a number: ${value}`);
  return parsed;
}
