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

/** Families whose protocol is implemented. Raise a level only after it was earned. */
function supportFor(row: { type: number; protocolId: number }): SupportLevel {
  if (CHIP_TYPES[row.type] === "memory" && row.protocolId === PROTOCOL_I2C_24C)
    return "experimental";
  return "listed";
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
        support: HARDWARE_VERIFIED.has(base)
          ? "hardware-verified"
          : supportFor({ type: num("type"), protocolId }),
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
