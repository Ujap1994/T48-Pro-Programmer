/**
 * Byte-level link to a programmer. Endpoints are full USB endpoint addresses
 * (0x01 = OUT 1, 0x81 = IN 1, 0x82 = IN 2), the same values that appear in
 * recorded traces.
 */
export interface Transport {
  open(): Promise<void>;
  close(): Promise<void>;
  write(endpoint: number, data: Uint8Array, timeoutMs?: number): Promise<void>;
  read(endpoint: number, length: number, timeoutMs?: number): Promise<Uint8Array>;
}

export class TransportError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** No programmer is attached (or it is not visible to this process). */
export class DeviceNotFoundError extends TransportError {}

/** Another program (or another handle) already holds the programmer's interface. */
export class DeviceBusyError extends TransportError {}

/** The operating system denied access (missing driver or permissions). */
export class DeviceAccessError extends TransportError {}

/** A transfer did not complete in time. */
export class TransportTimeoutError extends TransportError {}
