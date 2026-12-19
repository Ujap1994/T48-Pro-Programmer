import type { ChipEntry } from "../chips/types";
import {
  Endpoint as Ep,
  buildBeginTransaction,
  buildEndTransaction,
  buildReadBlock,
  buildStatusRequest,
  buildVersionRequest,
  buildWriteBlock,
  parseStatus,
  parseVersionResponse,
  STATUS_REPLY_BYTES,
  VERSION_REPLY_BYTES,
  type DeviceInfo,
  type DeviceStatus,
} from "./commands";
import { BootloaderModeError, DeviceLostError, OvercurrentError, T48Error } from "./errors";
import type { Transport } from "../transport/transport";

/** Reads shorter than this are fetched as 64 bytes and trimmed (as the vendor tools do). */
const MIN_PAYLOAD_READ = 64;

/**
 * A connected T48. Every method that talks to the device turns transport
 * failures into `DeviceLostError`; errors raised by `connect` keep their type
 * (busy, not found, ...) so the caller can explain them.
 */
export class T48Device {
  private inTransaction = false;

  private constructor(
    private readonly transport: Transport,
    readonly info: DeviceInfo,
  ) {}

  static async connect(transport: Transport): Promise<T48Device> {
    await transport.open();
    try {
      await transport.write(Ep.COMMAND_OUT, buildVersionRequest());
      const info = parseVersionResponse(await transport.read(Ep.REPLY_IN, VERSION_REPLY_BYTES));
      if (info.bootloader) {
        throw new BootloaderModeError(
          "The programmer is in bootloader mode. Its firmware must be restored with the vendor tool; this app never touches programmer firmware.",
        );
      }
      return new T48Device(transport, info);
    } catch (error) {
      await transport.close().catch(() => undefined);
      throw error;
    }
  }

  async status(): Promise<DeviceStatus> {
    return this.io(async () => {
      await this.transport.write(Ep.COMMAND_OUT, buildStatusRequest());
      return parseStatus(await this.transport.read(Ep.REPLY_IN, STATUS_REPLY_BYTES));
    });
  }

  /** Reads the status and throws `OvercurrentError` when the programmer tripped its current limit. */
  async checkStatus(): Promise<DeviceStatus> {
    const status = await this.status();
    if (status.overcurrent) {
      throw new OvercurrentError(
        "The programmer reported over-current. Check the chip and its orientation.",
      );
    }
    return status;
  }

  /**
   * Powers the chip up and checks over-current right away. If it tripped, the
   * transaction is ended (power off) before the error is thrown.
   */
  async beginTransaction(chip: ChipEntry): Promise<void> {
    await this.io(async () => {
      this.inTransaction = true; // power may already be on once the command is sent
      await this.transport.write(Ep.COMMAND_OUT, buildBeginTransaction(chip));
    });
    try {
      await this.checkStatus();
    } catch (error) {
      if (error instanceof OvercurrentError) await this.endTransaction().catch(() => undefined);
      throw error;
    }
  }

  /** Powers the chip down. Does nothing when no transaction is open. */
  async endTransaction(): Promise<void> {
    if (!this.inTransaction) return;
    this.inTransaction = false;
    await this.io(() => this.transport.write(Ep.COMMAND_OUT, buildEndTransaction()));
  }

  async readBlock(address: number, length: number): Promise<Uint8Array> {
    return this.io(async () => {
      await this.transport.write(Ep.COMMAND_OUT, buildReadBlock(address, length));
      const wanted = Math.max(length, MIN_PAYLOAD_READ);
      const data = await this.transport.read(Ep.DATA_IN, wanted);
      return data.slice(0, length);
    });
  }

  /** Sends one block; `payloadLength` (default: the data length) is padded with 0xFF. */
  async writeBlock(address: number, data: Uint8Array, payloadLength = data.length): Promise<void> {
    await this.io(async () => {
      await this.transport.write(Ep.COMMAND_OUT, buildWriteBlock(address, data.length));
      const payload = new Uint8Array(payloadLength).fill(0xff);
      payload.set(data);
      await this.transport.write(Ep.DATA_OUT, payload);
    });
  }

  async close(): Promise<void> {
    await this.transport.close();
  }

  private async io<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof T48Error) throw error;
      const detail = error instanceof Error ? error.message : String(error);
      throw new DeviceLostError(`Lost contact with the programmer: ${detail}`, { cause: error });
    }
  }
}
