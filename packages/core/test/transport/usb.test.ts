import { describe, expect, it } from "vitest";
import {
  DeviceAccessError,
  DeviceBusyError,
  DeviceNotFoundError,
  TransportError,
  TransportTimeoutError,
} from "../../src/transport/transport";
import {
  T48_USB_IDS,
  UsbTransport,
  classifyUsbError,
  type UsbBackend,
  type UsbPort,
} from "../../src/transport/usb";

/** Hand-written fake of the USB layer: records calls, can be told to fail. */
class FakePort implements UsbPort {
  calls: string[] = [];
  inQueue: Uint8Array[] = [];
  claimError?: Error;
  transferError?: Error;
  async claim(): Promise<void> {
    this.calls.push("claim");
    if (this.claimError) throw this.claimError;
  }
  async release(): Promise<void> {
    this.calls.push("release");
  }
  async transferOut(endpoint: number, data: Uint8Array): Promise<void> {
    if (this.transferError) throw this.transferError;
    this.calls.push(`out:0x${endpoint.toString(16)}:${Buffer.from(data).toString("hex")}`);
  }
  async transferIn(endpoint: number, length: number): Promise<Uint8Array> {
    if (this.transferError) throw this.transferError;
    this.calls.push(`in:0x${endpoint.toString(16)}:${length}`);
    return this.inQueue.shift() ?? new Uint8Array(0);
  }
}

const backendWith = (port: UsbPort | undefined): UsbBackend => ({
  find: async (vid, pid) => {
    expect([vid, pid]).toEqual([T48_USB_IDS.vid, T48_USB_IDS.pid]);
    return port;
  },
});

const BUSY_MESSAGE =
  "claimInterface error: could not open interface for exclusive access (error 0xe00002c5)";

describe("UsbTransport", () => {
  it("rejects open() with DeviceNotFoundError when no T48 is attached", async () => {
    const t = new UsbTransport(backendWith(undefined));
    await expect(t.open()).rejects.toBeInstanceOf(DeviceNotFoundError);
  });

  it("rejects open() with DeviceBusyError when another program holds the interface", async () => {
    const port = new FakePort();
    port.claimError = new Error(BUSY_MESSAGE);
    const t = new UsbTransport(backendWith(port));
    await expect(t.open()).rejects.toBeInstanceOf(DeviceBusyError);
  });

  it("passes endpoint address and bytes through and returns received bytes", async () => {
    const port = new FakePort();
    port.inQueue.push(Uint8Array.from([1, 2, 3]));
    const t = new UsbTransport(backendWith(port));
    await t.open();
    await t.write(0x01, Uint8Array.from([0x0d, 0x00, 0x80, 0x00]));
    const got = await t.read(0x82, 128);
    expect(Array.from(got)).toEqual([1, 2, 3]);
    expect(port.calls).toEqual(["claim", "out:0x1:0d008000", "in:0x82:128"]);
  });

  it("maps a cancelled transfer to TransportTimeoutError", async () => {
    const port = new FakePort();
    const t = new UsbTransport(backendWith(port));
    await t.open();
    port.transferError = new Error("Cancelled");
    await expect(t.read(0x81, 32)).rejects.toBeInstanceOf(TransportTimeoutError);
  });

  it("refuses transfers before open() and after close()", async () => {
    const port = new FakePort();
    const t = new UsbTransport(backendWith(port));
    await expect(t.write(0x01, new Uint8Array(1))).rejects.toBeInstanceOf(TransportError);
    await t.open();
    await t.close();
    expect(port.calls).toEqual(["claim", "release"]);
    await expect(t.read(0x81, 1)).rejects.toBeInstanceOf(TransportError);
  });
});

describe("classifyUsbError", () => {
  it.each([
    [BUSY_MESSAGE, "busy"],
    ["Device or resource busy", "busy"],
    ["Cancelled", "timeout"],
    ["NOT_SUPPORTED", "access"],
    ["LIBUSB_ERROR_ACCESS", "access"],
    ["Access denied (insufficient permissions)", "access"],
    ["something unexpected", "other"],
  ] as const)("classifies %j as %s", (message, kind) => {
    expect(classifyUsbError(new Error(message))).toBe(kind);
  });

  it("keeps access errors distinct from busy errors", async () => {
    const port = new FakePort();
    port.claimError = new Error("NOT_SUPPORTED");
    await expect(new UsbTransport(backendWith(port)).open()).rejects.toBeInstanceOf(
      DeviceAccessError,
    );
  });
});
