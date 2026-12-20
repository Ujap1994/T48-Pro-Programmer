/**
 * Chip flags, decoded exactly as the reference tool (minipro `database.c`, GPL-3.0-or-later) does. The raw value
 * is the database column `flags` (see `ChipEntry.flags`).
 */
import type { ChipEntry } from "./types";

const FLAG_HAS_CHIP_ID = 0x00000020;
const FLAG_DATA_MEMORY_ADDRESS = 0x00001000;
const FLAG_DATA_BUS_WIDTH = 0x00002000;

type WithFlags = Pick<ChipEntry, "flags">;

/** The chip has an ID the programmer can read. (A non-zero `chipId` alone does not say so.) */
export function hasChipId(chip: WithFlags): boolean {
  return (chip.flags & FLAG_HAS_CHIP_ID) !== 0;
}

/** 16-bit organisation: the programmer is addressed in words (the byte address halved). */
export function isWordOrganised(chip: WithFlags): boolean {
  return (chip.flags & FLAG_DATA_BUS_WIDTH) !== 0;
}

/** Some microcontrollers map their data memory to another address in programming mode (the page size). */
export function dataOffset(chip: Pick<ChipEntry, "flags" | "pageSize">): number {
  return (chip.flags & FLAG_DATA_MEMORY_ADDRESS) !== 0 ? chip.pageSize : 0;
}
