import { usb } from "usb";
import type { UsbBackend, UsbPort } from "./usb";

const INTERFACE = 0;
const ENDPOINT_NUMBER_MASK = 0x7f;

/** `usb` (WebUSB-style, Rust/nusb) wrapped as a `UsbPort`. */
class NodeUsbPort implements UsbPort {
  constructor(
    private readonly device: NonNullable<Awaited<ReturnType<typeof usb.findDeviceByIds>>>,
  ) {}

  async claim(): Promise<void> {
    await this.device.open();
    if (!this.device.configuration) await this.device.selectConfiguration(1);
    await this.device.claimInterface(INTERFACE);
  }

  async release(): Promise<void> {
    try {
      await this.device.releaseInterface(INTERFACE);
    } finally {
      await this.device.close();
    }
  }

  async transferOut(endpoint: number, data: Uint8Array, timeoutMs: number): Promise<void> {
    await this.device.nativeTransferOut(endpoint & ENDPOINT_NUMBER_MASK, timeoutMs, data);
  }

  async transferIn(endpoint: number, length: number, timeoutMs: number): Promise<Uint8Array> {
    const data = await this.device.nativeTransferIn(
      endpoint & ENDPOINT_NUMBER_MASK,
      timeoutMs,
      length,
    );
    return data ?? new Uint8Array(0);
  }
}

export const nodeUsbBackend: UsbBackend = {
  async find(vid, pid) {
    const device = await usb.findDeviceByIds(vid, pid);
    return device ? new NodeUsbPort(device) : undefined;
  },
};
