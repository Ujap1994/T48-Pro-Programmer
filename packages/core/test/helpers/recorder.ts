import type { Transport } from "../../src/transport/transport";

/** Test helper: wraps a transport, records every attempted write and can start failing. */
export class Recorder implements Transport {
  /** Every write attempted, including ones that failed. */
  readonly writes: { endpoint: number; data: Uint8Array }[] = [];
  private failure: { after: number; error: Error } | undefined;
  private transfers = 0;

  constructor(private readonly inner: Transport) {}

  /** After `after` more successful transfers every transfer throws `error`. */
  failAfter(after: number, error: Error): void {
    this.failure = { after: this.transfers + after, error };
  }

  /** First byte (command) of every attempted write on the command endpoint. */
  commands(): number[] {
    return this.writes.filter((w) => w.endpoint === 0x01).map((w) => w.data[0] ?? -1);
  }

  open(): Promise<void> {
    return this.inner.open();
  }

  close(): Promise<void> {
    return this.inner.close();
  }

  async write(endpoint: number, data: Uint8Array, timeoutMs?: number): Promise<void> {
    this.writes.push({ endpoint, data: Uint8Array.from(data) });
    this.checkFailure();
    this.transfers++;
    await this.inner.write(endpoint, data, timeoutMs);
  }

  async read(endpoint: number, length: number, timeoutMs?: number): Promise<Uint8Array> {
    this.checkFailure();
    this.transfers++;
    return this.inner.read(endpoint, length, timeoutMs);
  }

  private checkFailure(): void {
    if (this.failure && this.transfers >= this.failure.after) throw this.failure.error;
  }
}
