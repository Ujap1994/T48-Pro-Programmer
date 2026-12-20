import type { RawChipRow } from "./infoic";
import { decodePackage, packageLabel } from "./package";
import type { ChipEntry, ChipFilter, ChipType, SupportLevel } from "./types";

/** Compact on-disk form of the chip database (`data/chips.json`). */
export interface ChipsFile {
  format: "t48-chips/1";
  source: string;
  manufacturers: string[];
  /** Order of the values in each row. */
  columns: readonly string[];
  rows: (number | string | null)[][];
}

const COLUMNS = [
  "manufacturer",
  "names",
  "type",
  "protocolId",
  "variant",
  "readBuffer",
  "writeBuffer",
  "codeSize",
  "dataSize",
  "dataSize2",
  "pageSize",
  "pagesPerBlock",
  "chipId",
  "voltages",
  "pulseDelay",
  "flags",
  "chipInfo",
  "pinMap",
  "packageDetails",
  "config",
] as const;

const CHIP_TYPES: Readonly<Record<number, ChipType>> = {
  1: "memory",
  2: "mcu",
  3: "pld",
  4: "sram",
  5: "logic",
  6: "nand",
  7: "emmc",
  8: "vga",
};

const PROTOCOL_I2C_24C = 0x01;

/**
 * Entries exercised on a real T48 with a real chip (see docs/hardware).
 * Only the exact entry tested: other package variants of the same chip and the
 * rest of the family stay "experimental" until they are tested too.
 */
const HARDWARE_VERIFIED = new Set(["MICROCHIP memory/24LC64"]);

/**
 * Memory protocols whose READ request sequence was compared with the reference tool (minipro, run against a fake
 * USB layer, see tools/chipdb/read-reference.ts): BEGIN, STATUS, [READ, STATUS] per block, END, preceded by the chip
 * ID check (BEGIN, STATUS, READID, END) for chips that have an ID. Protocol 1 (I2C) is verified further, see below.
 */
export const READ_VERIFIED_PROTOCOLS: ReadonlySet<number> = new Set([
  0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x12,
  0x13, 0x14, 0x27, 0x28, 0x29, 0x30,
]);

/** Larger memories stay listed: a whole-chip image is held in memory (and sent to the window) in one piece. */
export const MAX_READ_BYTES = 64 * 1024 * 1024;

/**
 * Entries the reference tool refuses to load ("An error occurred while parsing XML database"): there is nothing to
 * compare their requests with, so they stay listed. Found by tools/chipdb/read-compare.ts.
 */
const REFERENCE_CANNOT_LOAD: ReadonlySet<string> = new Set([
  "ATMEL/AT28C256E",
  "ATMEL/AT28C256E@SOIC28",
  "ATMEL/AT28C256E@PLCC32",
]);

interface Capabilities {
  support: SupportLevel;
  canRead: boolean;
  canWrite: boolean;
}

/**
 * What the app may do with a chip. Writing is limited to I2C EEPROMs (protocol 1, tested on real hardware).
 * Memories of the verified read protocols can be read: *trace-verified*, read-only. A chip with extra data memory
 * (OTP, security registers) is read differently by the reference tool and stays listed. Raise a level only after
 * it was earned.
 */
function capabilitiesFor(row: {
  base: string;
  type: number;
  protocolId: number;
  dataSize: number;
  dataSize2: number;
  readBuffer: number;
  codeSize: number;
}): Capabilities {
  const type = CHIP_TYPES[row.type];
  const listed: Capabilities = { support: "listed", canRead: false, canWrite: false };
  if (REFERENCE_CANNOT_LOAD.has(row.base)) return listed;
  if (type === "memory" && row.protocolId === PROTOCOL_I2C_24C) {
    // A second memory area (user data) is read by the reference tool as well; this version reads the main one only.
    return row.dataSize === 0 && row.dataSize2 === 0
      ? { support: "experimental", canRead: true, canWrite: true }
      : listed;
  }
  const readable =
    (type === "memory" || type === "sram") &&
    READ_VERIFIED_PROTOCOLS.has(row.protocolId) &&
    row.dataSize === 0 &&
    row.dataSize2 === 0 &&
    row.readBuffer > 0 &&
    row.codeSize > 0 &&
    row.codeSize <= MAX_READ_BYTES;
  return readable ? { support: "trace-verified", canRead: true, canWrite: false } : listed;
}

export function rowsToFile(rows: readonly RawChipRow[], source: string): ChipsFile {
  const manufacturers = [...new Set(rows.map((r) => r.manufacturer))];
  return {
    format: "t48-chips/1",
    source,
    manufacturers,
    columns: COLUMNS,
    rows: rows.map((r) =>
      COLUMNS.map((c) => (c === "manufacturer" ? manufacturers.indexOf(r.manufacturer) : r[c])),
    ),
  };
}

export function expandChips(file: ChipsFile): ChipEntry[] {
  const index = (name: string): number => file.columns.indexOf(name);
  const col = Object.fromEntries(COLUMNS.map((c) => [c, index(c)])) as Record<
    (typeof COLUMNS)[number],
    number
  >;
  const chips: ChipEntry[] = [];
  const occurrences = new Map<string, number>();
  for (const r of file.rows) {
    const num = (c: (typeof COLUMNS)[number]): number => Number(r[col[c]] ?? 0);
    const manufacturer = file.manufacturers[num("manufacturer")] ?? "";
    const info = decodePackage({ packageDetails: num("packageDetails"), pinMap: num("pinMap") });
    const type = CHIP_TYPES[num("type")] ?? "unknown";
    const protocolId = num("protocolId");
    for (const name of String(r[col.names]).split(",")) {
      // The source sometimes defines one name twice (e.g. different chip-ID revisions).
      const base = `${manufacturer}/${name}`;
      const occurrence = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, occurrence);
      chips.push({
        id: occurrence === 1 ? base : `${base}#${occurrence}`,
        name,
        manufacturer,
        type,
        package: packageLabel(name, info),
        protocolId,
        variant: num("variant"),
        codeSize: num("codeSize"),
        dataSize: num("dataSize"),
        dataSize2: num("dataSize2"),
        pageSize: num("pageSize"),
        pagesPerBlock: num("pagesPerBlock"),
        readBuffer: num("readBuffer"),
        writeBuffer: num("writeBuffer"),
        chipId: num("chipId"),
        voltages: num("voltages"),
        pulseDelay: num("pulseDelay"),
        flags: num("flags"),
        chipInfo: num("chipInfo"),
        pinMap: num("pinMap"),
        packageDetails: num("packageDetails"),
        config: (r[col.config] as string | null) ?? null,
        ...(HARDWARE_VERIFIED.has(base)
          ? ({ support: "hardware-verified", canRead: true, canWrite: true } as const)
          : capabilitiesFor({
              base,
              type: num("type"),
              protocolId,
              dataSize: num("dataSize"),
              dataSize2: num("dataSize2"),
              readBuffer: num("readBuffer"),
              codeSize: num("codeSize"),
            })),
      });
    }
  }
  return chips;
}

export interface ChipDatabase {
  readonly chips: readonly ChipEntry[];
  search(query: string, filter?: ChipFilter): ChipEntry[];
  get(id: string): ChipEntry | undefined;
  manufacturers(): string[];
  packages(): string[];
}

export function createChipDatabase(file: ChipsFile): ChipDatabase {
  const chips = expandChips(file);
  const byId = new Map(chips.map((c) => [c.id, c]));
  const haystack = chips.map((c) => `${c.name} ${c.manufacturer} ${c.package}`.toLowerCase());
  const sorted = (values: Iterable<string>): string[] =>
    [...new Set(values)].sort((a, b) => a.localeCompare(b));

  return {
    chips,
    get: (id) => byId.get(id),
    manufacturers: () => sorted(chips.map((c) => c.manufacturer)),
    packages: () => sorted(chips.map((c) => c.package)),
    search(query, filter = {}) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const hits: { chip: ChipEntry; rank: number }[] = [];
      chips.forEach((chip, i) => {
        if (filter.manufacturer !== undefined && chip.manufacturer !== filter.manufacturer) return;
        if (filter.type !== undefined && chip.type !== filter.type) return;
        if (filter.package !== undefined && chip.package !== filter.package) return;
        if (filter.support !== undefined && chip.support !== filter.support) return;
        const text = haystack[i] ?? "";
        if (!words.every((w) => text.includes(w))) return;
        const startsWith = words[0] !== undefined && chip.name.toLowerCase().startsWith(words[0]);
        hits.push({ chip, rank: startsWith ? 0 : 1 });
      });
      return hits.sort((a, b) => a.rank - b.rank).map((h) => h.chip);
    },
  };
}

/** Size of the main memory the programmer reads and writes for this chip. */
export function expectedSize(chip: ChipEntry): number {
  return chip.codeSize;
}

export function checkWriteSize(
  chip: ChipEntry,
  bytes: number,
): { ok: true } | { ok: false; reason: string } {
  const expected = expectedSize(chip);
  if (bytes === expected) return { ok: true };
  return {
    ok: false,
    reason: `The file has ${bytes} bytes, but ${chip.name} holds exactly ${expected} bytes (0x${expected.toString(16)}).`,
  };
}
