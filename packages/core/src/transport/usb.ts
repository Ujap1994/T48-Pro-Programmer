import {
  DeviceAccessError,
  DeviceBusyError,
  DeviceNotFoundError,
  TransportError,
  TransportTimeoutError,
  type Transport,
} from "./transport";

/** USB identifiers of the XGecu T48 (shared with other XGecu programmers). */
export const T48_USB_IDS = { vid: 0xa466, pid: 0x0a53 } as const;

const DEFAULT_TIMEOUT_MS = 5000;

/** One physical device, as seen by a USB library. Endpoints are full addresses. */
export interface UsbPort {
  claim(): Promise<void>;
  release(): Promise<void>;
  transferOut(endpoint: number, data: Uint8Array, timeoutMs: number): Promise<void>;
  transferIn(endpoint: number, length: number, timeoutMs: number): Promise<Uint8Array>;
}

/** Looks devices up; the real implementation lives in `usb-node.ts`. */
export interface UsbBackend {
  find(vid: number, pid: number): Promise<UsbPort | undefined>;
}

export type UsbErrorKind = "busy" | "access" | "timeout" | "other";

/**
 * Sorts a low-level USB error into a kind we can explain to the user.
 * Busy must be tested before access: macOS words a busy interface as
 * "...exclusive access...".
 */
export function classifyUsbError(error: unknown): UsbErrorKind {
  const message = error instanceof Error ? error.message : String(error);
  if (/exclusive access|0xe00002c5|\bbusy\b|EBUSY|in use/i.test(message)) return "busy";
  if (/^cancelled$|timed? ?out|ETIMEDOUT/i.test(message.trim())) return "timeout";
  if (/NOT_SUPPORTED|access|permission|denied|EACCES|EPERM/i.test(message)) return "access";
  return "other";
}

export class UsbTransport implements Transport {
  private port: UsbPort | undefined;

  constructor(private readonly backend: UsbBackend) {}

  async open(): Promise<void> {
    if (this.port) return;
    const port = await this.backend.find(T48_USB_IDS.vid, T48_USB_IDS.pid);
    if (!port) throw new DeviceNotFoundError("No T48 programmer found on USB.");
    try {
      await port.claim();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      switch (classifyUsbError(error)) {
        case "busy":
          throw new DeviceBusyError(
            "The programmer is in use by another program. Close it and try again.",
            { cause: error },
          );
        case "access":
          throw new DeviceAccessError(`Access to the programmer was denied: ${detail}`, {
            cause: error,
          });
        default:
          throw new TransportError(`Could not open the programmer: ${detail}`, { cause: error });
      }
    }
    this.port = port;
  }

  async close(): Promise<void> {
    const port = this.port;
    this.port = undefined;
    if (!port) return;
    try {
      await port.release();
    } catch {
      // Releasing a device that has already gone away is not an error.
    }
  }

  async write(endpoint: number, data: Uint8Array, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<void> {
    await this.transfer(() => this.openPort().transferOut(endpoint, data, timeoutMs));
  }

  async read(
    endpoint: number,
    length: number,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  ): Promise<Uint8Array> {
    return this.transfer(() => this.openPort().transferIn(endpoint, length, timeoutMs));
  }

  private openPort(): UsbPort {
    if (!this.port) throw new TransportError("The programmer connection is not open.");
    return this.port;
  }

  private async transfer<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof TransportError) throw error;
      const detail = error instanceof Error ? error.message : String(error);
      if (classifyUsbError(error) === "timeout") {
        throw new TransportTimeoutError("The programmer did not answer in time.", {
          cause: error,
        });
      }
      throw new TransportError(`USB transfer failed: ${detail}`, { cause: error });
    }
  }
}
