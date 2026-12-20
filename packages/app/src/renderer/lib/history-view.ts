import { diffBuffers } from "@t48/core/tools";

export interface DiffSummary {
  identical: boolean;
  differingBytes: number;
  ranges: number;
  /** Address of the first differing byte. */
  first: number | undefined;
  lengthDiff: number;
}

/** What the history shows after comparing two dumps (or a dump and the editor data). */
export function summariseDiff(a: Uint8Array, b: Uint8Array): DiffSummary {
  const diff = diffBuffers(a, b);
  return {
    identical: diff.identical,
    differingBytes: diff.differingBytes,
    ranges: diff.ranges.length,
    first: diff.ranges[0]?.start,
    lengthDiff: diff.lengthDiff,
  };
}

/** The first eight hex digits of a checksum, or a dash when the dump has none (old backups). */
export function shortHash(sha256: string | null): string {
  return sha256 ? sha256.slice(0, 8) : "—";
}

/** `0x0000001F`, like the offsets of the hex view. */
export function formatAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(8, "0")}`;
}
