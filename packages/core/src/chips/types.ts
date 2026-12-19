export type SupportLevel = "hardware-verified" | "trace-verified" | "experimental" | "listed";

export type ChipType =
  "memory" | "mcu" | "pld" | "sram" | "logic" | "nand" | "emmc" | "vga" | "unknown";

export interface ChipEntry {
  /** `<manufacturer>/<name>`, with `#2`, `#3` for names the source defines more than once. */
  id: string;
  /** Name as minipro and the CLI know it, e.g. `24LC64@SOIC8`. */
  name: string;
  manufacturer: string;
  type: ChipType;
  package: string;
  protocolId: number;
  variant: number;
  codeSize: number;
  dataSize: number;
  dataSize2: number;
  pageSize: number;
  pagesPerBlock: number;
  readBuffer: number;
  writeBuffer: number;
  chipId: number;
  voltages: number;
  pulseDelay: number;
  flags: number;
  chipInfo: number;
  /** Raw 32-bit value including programmer flag bits (decode with `decodePackage`). */
  pinMap: number;
  packageDetails: number;
  config: string | null;
  support: SupportLevel;
}

export interface ChipFilter {
  manufacturer?: string;
  type?: ChipType;
  package?: string;
  support?: SupportLevel;
}
