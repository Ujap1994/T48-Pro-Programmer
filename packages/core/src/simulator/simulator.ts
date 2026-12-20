import { Cmd, Endpoint } from "../t48/commands";
import type { ChipEntry } from "../chips/types";
import { idByteCount } from "../t48/chip-id";
import { DiagCmd, ALL_PINS, type Rails } from "../t48/diagnostics";
import { PinModel } from "./pins";
import {
  DeviceBusyError,
  TransportError,
  TransportTimeoutError,
  type Transport,
} from "../transport/transport";

export interface SimulatorOptions {
  /** Delay added to every transfer, to imitate a slow device (tests of long-running jobs). */
  latencyMs?: number;
  /** Initial chip contents; shorter data is padded with 0xFF, a blank chip is all 0xFF. */
  contents?: Uint8Array;
  /** What the programmer answers to "read the chip ID" (default: nothing, as with an empty socket). */
  id?: { value: number; type?: number };
  /** The programmer's supply rails in volts; unset ones keep the idle readings of a real T48. */
  rails?: Partial<Rails>;
  /** Pins (1-based) shorted to GND or to a supply, to test the pin scan and the self-test. */
  pins?: { stuckLow?: number[]; stuckHigh?: number[] };
  faults?: {
    /** Another program holds the interface: `open()` fails. */
    busy?: boolean;
    /** The programmer reports over-current as soon as the chip is powered. */
    overcurrent?: boolean;
    /** The programmer disappears after this many transfers. */
    unplugAfterTransfers?: number;
    /** The programmer's verify-while-writing fails at this address. */
    verifyFailAddress?: number;
    /** The over-current protection of this rail does not react (the self-test must notice). */
    protectionBroken?: "vpp" | "vcc";
  };
}

/** Raw ADC values of a real T48 at idle (firmware 00.1.35): VPP 11.21 V, USB 4.94 V, VCC 3.39 V, VCCIO 3.27 V. */
const IDLE_RAILS_RAW = { vpp: 0x488, usb: 0x5e2, vcc: 0x4e4, vccio: 0x7f1 };
const RAIL_SCALE = {
  vpp: { mul: 0xf78, den: 0x1000, offset: 0 },
  usb: { mul: 0xccf6, den: 0x27000, offset: 0 },
  vcc: { mul: 0xb32e, den: 0x27000, offset: 0x14 },
  vccio: { mul: 0x294, den: 0x1000, offset: 0 },
} as const;

/** The raw value that the reference arithmetic turns back into `volts` (as close as 16 bits allow). */
function railRaw(rail: keyof Rails, volts: number): number {
  const { mul, den, offset } = RAIL_SCALE[rail];
  const hundredths = Math.round(volts * 100);
  const estimate = Math.max(0, Math.round(((hundredths + offset) * den) / mul));
  for (let raw = estimate - 3; raw <= estimate + 3; raw++) {
    if (raw >= 0 && Math.floor((raw * mul) / den) - offset === hundredths) return raw;
  }
  return Math.min(0xffff, estimate);
}

const le16 = (b: Uint8Array, at: number): number => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const le32 = (b: Uint8Array, at: number): number => (le16(b, at) | (le16(b, at + 2) << 16)) >>> 0;
const MIN_PAYLOAD_READ = 64;

/**
 * A virtual T48 with one I2C EEPROM in its socket. It speaks the same wire
 * format as the real programmer for the commands this app implements
 * (checked against recorded traffic), so `T48Device` runs on it unchanged.
 */
export class SimulatorTransport implements Transport {
  private opened = false;
  private memory: Uint8Array;
  private on = false;
  private transfers = 0;
  private gone = false;
  private readonly replies = new Map<number, Uint8Array[]>();
  private pendingWrite: { address: number; size: number } | undefined;
  private writeStatus: { error: number; address: number; c1: number; c2: number } | undefined;

  private readonly pins: PinModel;
  private readonly driverLog: number[] = [];
  private idInfo: { value: number; type: number; width: number };

  constructor(private readonly options: SimulatorOptions = {}) {
    this.memory = Uint8Array.from(options.contents ?? []);
    const initialId = options.id?.value ?? 0;
    this.idInfo = { value: initialId, type: options.id?.type ?? 1, width: idByteCount(initialId) };
    this.pins = new PinModel({
      stuckLow: options.pins?.stuckLow,
      stuckHigh: options.pins?.stuckHigh,
      protectionBroken: options.faults?.protectionBroken,
    });
  }

  /** "Inserts" a chip: the simulator answers the chip ID of that chip from now on (or `id`, for a wrong chip). */
  insert(chip: ChipEntry, id: number = chip.chipId): void {
    // The programmer reads as many ID bytes as the inserted chip has, whatever the chip answers.
    this.idInfo = { value: id, type: 1, width: idByteCount(chip.chipId) };
  }

  /** Every pin command (reset, pulls, drivers, outputs) received so far, in order. */
  driverCommands(): number[] {
    return [...this.driverLog];
  }

  /** True when no pin is driven and no pull is set. */
  driversReset(): boolean {
    return this.pins.clean;
  }

  /** True while the chip is powered (between BEGIN and END transaction). */
  get powered(): boolean {
    return this.on;
  }

  /** The current chip contents. */
  contents(): Uint8Array {
    return Uint8Array.from(this.memory);
  }

  async open(): Promise<void> {
    if (this.options.faults?.busy)
      throw new DeviceBusyError("The simulated programmer is in use by another program.");
    this.opened = true;
  }

  async close(): Promise<void> {
    this.opened = false;
  }

  async write(endpoint: number, data: Uint8Array): Promise<void> {
    await this.delay();
    this.transfer();
    if (endpoint === Endpoint.DATA_OUT) return this.receivePayload(data);
    if (endpoint !== Endpoint.COMMAND_OUT)
      throw new TransportError(`Simulator: unexpected write endpoint 0x${endpoint.toString(16)}.`);
    this.command(data);
  }

  async read(endpoint: number, length: number): Promise<Uint8Array> {
    await this.delay();
    this.transfer();
    const reply = this.replies.get(endpoint)?.shift();
    if (!reply)
      throw new TransportTimeoutError(
        `Simulator: no data pending on endpoint 0x${endpoint.toString(16)}.`,
      );
    if (reply.length > length)
      throw new TransportError("Simulator: reply is longer than the requested length.");
    return reply;
  }

  private async delay(): Promise<void> {
    const ms = this.options.latencyMs ?? 0;
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  }

  private transfer(): void {
    if (!this.opened) throw new TransportError("The programmer connection is not open.");
    this.transfers++;
    const limit = this.options.faults?.unplugAfterTransfers;
    if (this.gone || (limit !== undefined && this.transfers > limit)) {
      this.gone = true;
      this.on = false;
      throw new TransportError("USB transfer failed: device disconnected");
    }
  }

  private queue(endpoint: number, data: Uint8Array): void {
    const list = this.replies.get(endpoint) ?? [];
    list.push(data);
    this.replies.set(endpoint, list);
  }

  private command(message: Uint8Array): void {
    switch (message[0]) {
      case Cmd.VERSION:
        return this.queue(Endpoint.REPLY_IN, this.versionReply());
      case Cmd.BEGIN_TRANSACTION:
        return this.begin(message);
      case Cmd.REQUEST_STATUS:
        return this.queue(Endpoint.REPLY_IN, this.statusReply());
      case Cmd.READ_CODE:
        return this.readBlock(message);
      case Cmd.WRITE_CODE:
        this.pendingWrite = { address: le32(message, 4), size: le16(message, 2) };
        return;
      case Cmd.END_TRANSACTION:
        this.on = false;
        return;
      case Cmd.READ_ID:
        return this.queue(Endpoint.REPLY_IN, this.idReply());
      case DiagCmd.MEASURE_VOLTAGES:
        return this.queue(Endpoint.REPLY_IN, this.measureReply());
      case DiagCmd.READ_PINS:
        return this.queue(Endpoint.REPLY_IN, this.pinsReply());
      default:
        if (this.pins.apply(message)) {
          this.driverLog.push(message[0] ?? 0);
          return;
        }
        throw new TransportError(
          `Simulator does not implement command 0x${(message[0] ?? 0).toString(16)}.`,
        );
    }
  }

  private begin(message: Uint8Array): void {
    const size = le32(message, 16);
    const memory = new Uint8Array(size).fill(0xff);
    memory.set(this.memory.subarray(0, size));
    this.memory = memory;
    this.on = true;
    this.writeStatus = undefined;
  }

  private readBlock(message: Uint8Array): void {
    const size = le16(message, 2);
    const address = le32(message, 4);
    const reply = new Uint8Array(Math.max(size, MIN_PAYLOAD_READ)).fill(0xff);
    reply.set(this.memory.subarray(address, address + size));
    this.queue(Endpoint.DATA_IN, reply);
  }

  private receivePayload(payload: Uint8Array): void {
    const pending = this.pendingWrite;
    if (!pending) throw new TransportError("Simulator: payload received without a write command.");
    this.pendingWrite = undefined;
    const failAt = this.options.faults?.verifyFailAddress;
    for (let i = 0; i < pending.size; i++) {
      const address = pending.address + i;
      const wanted = payload[i] ?? 0xff;
      if (failAt === address && !this.writeStatus) {
        this.writeStatus = { error: 1, address, c1: this.memory[address] ?? 0xff, c2: wanted };
        continue; // the chip keeps its old value at the failing address
      }
      this.memory[address] = wanted;
    }
  }

  private versionReply(): Uint8Array {
    const reply = new Uint8Array(63);
    reply.set([0x00, 0x01, 0x30, 0x00, 0x23, 0x01, 0x07, 0x00]);
    reply.set(new TextEncoder().encode("2024-01-0100:00"), 8); // date text, 16 bytes with the NUL
    reply.set([0x1a, 0x06, 0x00, 0x00, 0x01, 0x00, 0x00], 56); // supply voltage, USB speed
    return reply; // device code and serial number stay zero on purpose
  }

  private idReply(): Uint8Array {
    const reply = new Uint8Array(32);
    const { value, type, width: bytes } = this.idInfo;
    reply[0] = type;
    const little = type === 3 || type === 4;
    for (let i = 0; i < bytes; i++) {
      const byte = Math.floor(value / 2 ** (8 * (little ? i : bytes - 1 - i))) & 0xff;
      reply[2 + i] = byte;
    }
    return reply;
  }

  private measureReply(): Uint8Array {
    const reply = new Uint8Array(24);
    reply.set([DiagCmd.MEASURE_VOLTAGES, 0x01, 0x10, 0x00, 0x23, 0x01, 0x07, 0x00]);
    const rails = this.options.rails ?? {};
    const fields = [
      [8, "vpp"],
      [12, "usb"],
      [16, "vcc"],
      [20, "vccio"],
    ] as const;
    for (const [at, rail] of fields) {
      const volts = rails[rail];
      const raw = volts === undefined ? IDLE_RAILS_RAW[rail] : railRaw(rail, volts);
      reply[at] = raw & 0xff;
      reply[at + 1] = (raw >>> 8) & 0xff;
    }
    return reply;
  }

  private pinsReply(): Uint8Array {
    const reply = new Uint8Array(16);
    reply.set([DiagCmd.READ_PINS, 0x00, 0x10, 0x00, 0x23, 0x01, 0x07, 0x00]);
    const { levels, overcurrent } = this.pins.sample();
    reply[1] = overcurrent ? 1 : 0;
    for (let i = 0; i < ALL_PINS; i++) {
      if (levels[i]) reply[8 + (i >> 3)] = (reply[8 + (i >> 3)] ?? 0) | (1 << (i & 7));
    }
    return reply;
  }

  private statusReply(): Uint8Array {
    const reply = new Uint8Array(32);
    const status = this.writeStatus;
    if (status) {
      reply[0] = status.error;
      reply[2] = status.c1 & 0xff;
      reply[4] = status.c2 & 0xff;
      reply[8] = status.address & 0xff;
      reply[9] = (status.address >>> 8) & 0xff;
      reply[10] = (status.address >>> 16) & 0xff;
      reply[11] = (status.address >>> 24) & 0xff;
    }
    reply[12] = this.on && this.options.faults?.overcurrent ? 1 : 0;
    return reply;
  }
}
