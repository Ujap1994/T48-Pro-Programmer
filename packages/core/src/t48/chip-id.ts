/**
 * The chip ID check, as the reference tool (minipro `check_chip_id`, GPL-3.0-or-later) does it: for a chip that has
 * an ID, power it up, ask the programmer for the ID (`READID`), power it down, compare.
 */
import type { ChipEntry } from "../chips/types";
import type { T48Device } from "./device";
import { T48Error } from "./errors";

/** The programmer says how the ID is to be read: 1, 2 and 5 are plain, 3 has revision bits, 4 is for PICs. */
export type IdType = number;

/** The wrong chip is in the socket (or none). */
export class ChipIdMismatchError extends T48Error {
  constructor(
    readonly expected: number,
    readonly found: number,
    readonly type: IdType,
  ) {
    const hex = (n: number): string => `0x${n.toString(16).toUpperCase().padStart(4, "0")}`;
    super(
      `Wrong chip: expected the ID ${hex(expected)}, found ${hex(found)}. ` +
        "Check that the right chip is inserted, the right way round.",
    );
  }
}

/** How many bytes the ID needs (0 for a chip without an ID). */
export function idByteCount(chipId: number): number {
  if (chipId === 0) return 0;
  let count = 4;
  const masks = [0xff, 0xff00, 0xff0000, 0xff000000];
  while (count--) {
    if ((chipId & masks[count]!) >>> 0 !== 0) break;
  }
  return count + 1;
}

/** The ID bytes of the reply: big-endian, except the types 3 and 4 (little-endian); at most 4 bytes. */
export function parseReadIdReply(reply: Uint8Array, bytes: number): { type: IdType; id: number } {
  const type = reply[0] ?? 0;
  const length = Math.min(bytes, 4);
  const little = type === 3 || type === 4;
  let id = 0;
  for (let i = 0; i < length; i++) {
    const byte = reply[2 + i] ?? 0;
    id = little ? id + byte * 2 ** (8 * i) : id * 256 + byte;
  }
  return { type, id };
}

/** Does the ID that was read belong to the chip? Type 3 ignores the five revision bits; PICs are not memories. */
export function compareChipId(type: IdType, expected: number, found: number): boolean {
  switch (type) {
    case 1:
    case 2:
    case 5:
      return expected === found;
    case 3:
      return expected >>> 5 === found >>> 5;
    default:
      return false; // type 4 (PIC) is not used for memories, 0 means the programmer did not say
  }
}

export type ChipIdCheck =
  { ok: true; id: number } | { ok: false; expected: number; found: number; type: IdType };

/** Powers the chip up, reads its ID, powers it down again, and compares (for a chip that has an ID). */
export async function checkChipId(device: T48Device, chip: ChipEntry): Promise<ChipIdCheck> {
  await device.beginTransaction(chip);
  try {
    const { type, id } = await device.readId(idByteCount(chip.chipId));
    return compareChipId(type, chip.chipId, id)
      ? { ok: true, id }
      : { ok: false, expected: chip.chipId, found: id, type };
  } finally {
    await device.endTransaction().catch(() => undefined);
  }
}
