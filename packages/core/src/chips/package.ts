/**
 * Decoding of the `package_details` and `pin_map` attributes of the chip
 * database (derived from minipro, GPL-3.0-or-later).
 *
 * The database does NOT contain the ZIF-socket placement of a chip: the
 * programmer's firmware maps chip pins to ZIF pins from the `pin_map` byte and
 * the packed package value. This module only decodes what the database holds.
 */

const SMD_FLAG = 0x80000000;
const PIN_COUNT_MASK = 0x3f000000;
const ICSP_MASK = 0x0000ff00;
const ADAPTER_MASK = 0x000000ff;
/** Pin-count field values that denote a PLCC adapter instead of a count. */
const PLCC_ADAPTER_PINS: Readonly<Record<number, number>> = {
  0x38: 20,
  0x3e: 28,
  0x3f: 32,
  0x3d: 44,
};
const PLCC_THRESHOLD = 0x30;

const T56_FLAG = 0x10000000;
const TL866II_FLAG = 0x20000000;
const T48_FLAG = 0x40000000;
const DEVICE_MASK = T56_FLAG | T48_FLAG | TL866II_FLAG;

export interface PackageInfo {
  /** Real pin count (PLCC adapter codes resolved). */
  pinCount: number;
  plcc: boolean;
  /** Low byte of `package_details`. */
  adapterCode: number;
  /** Bits 8..15 of `package_details` (ICSP / package code, meaning not fully known). */
  icspCode: number;
  smd: boolean;
  /** Low byte of `pin_map`: sent to the programmer in BEGIN_TRANSACTION. */
  firmwarePinMap: number;
  /** A database entry without any programmer flag is valid for all programmers. */
  supportedBy: { tl866ii: boolean; t48: boolean; t56: boolean };
}

export function decodePackage(entry: { packageDetails: number; pinMap: number }): PackageInfo {
  const details = entry.packageDetails >>> 0;
  const pinField = (details & PIN_COUNT_MASK) >>> 24;
  const flags = entry.pinMap & DEVICE_MASK;
  const all = flags === 0;
  return {
    pinCount: PLCC_ADAPTER_PINS[pinField] ?? pinField,
    plcc: pinField > PLCC_THRESHOLD,
    adapterCode: details & ADAPTER_MASK,
    icspCode: (details & ICSP_MASK) >>> 8,
    smd: (details & SMD_FLAG) !== 0,
    firmwarePinMap: entry.pinMap & 0xff,
    supportedBy: {
      tl866ii: all || (flags & TL866II_FLAG) !== 0,
      t48: all || (flags & T48_FLAG) !== 0,
      t56: all || (flags & T56_FLAG) !== 0,
    },
  };
}

/** `24LC64@SOIC8` -> `SOIC8`; a plain name is a DIP (or PLCC for PLCC devices). */
export function packageLabel(name: string, info: PackageInfo): string {
  const at = name.indexOf("@");
  if (at >= 0 && at < name.length - 1) return name.slice(at + 1);
  return info.plcc ? `PLCC${info.pinCount}` : `DIP${info.pinCount}`;
}
