import { TransportError, type Transport } from "./transport";
import type { TraceEntry } from "./trace";

/** The code under test did not talk to the programmer the way the recording did. */
export class TraceMismatchError extends TransportError {}

const toHex = (data: Uint8Array): string => Buffer.from(data).toString("hex");

/**
 * Plays back a recorded trace: every write must match the next recorded
 * `out` entry byte for byte, every read returns the next recorded `in` entry.
 */
export class ReplayTransport implements Transport {
  private position = 0;

  constructor(private readonly entries: readonly TraceEntry[]) {}

  async open(): Promise<void> {}

  async close(): Promise<void> {}

  async write(endpoint: number, data: Uint8Array): Promise<void> {
    const entry = this.next("write");
    const actual = toHex(data);
    if (entry.dir !== "out" || entry.ep !== endpoint || entry.hex !== actual) {
      throw new TraceMismatchError(
        `Trace mismatch at entry ${entry.i}: expected ${entry.dir} ep 0x${entry.ep.toString(16)} ` +
          `${entry.hex}, got out ep 0x${endpoint.toString(16)} ${actual}.`,
      );
    }
  }

  async read(endpoint: number, length: number): Promise<Uint8Array> {
    const entry = this.next("read");
    const recorded = Buffer.from(entry.hex, "hex");
    if (entry.dir !== "in" || entry.ep !== endpoint || recorded.length > length) {
      throw new TraceMismatchError(
        `Trace mismatch at entry ${entry.i}: expected ${entry.dir} ep 0x${entry.ep.toString(16)} ` +
          `${recorded.length} bytes, got read ep 0x${endpoint.toString(16)} up to ${length} bytes.`,
      );
    }
    return new Uint8Array(recorded);
  }

  /** True when every recorded entry has been consumed. */
  isFinished(): boolean {
    return this.position >= this.entries.length;
  }

  private next(action: string): TraceEntry {
    const entry = this.entries[this.position];
    if (!entry) {
      throw new TraceMismatchError(`Trace exhausted: unexpected ${action} after the last entry.`);
    }
    this.position++;
    return entry;
  }
}
