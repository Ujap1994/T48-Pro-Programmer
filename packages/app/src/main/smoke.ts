/**
 * Packaging self-test: with T48_SMOKE=1 the app opens and releases the
 * programmer once (no commands are sent), prints one JSON line and exits.
 * It proves that the native USB module loads inside Electron, also from a
 * packaged app.
 */
import { DeviceBusyError, DeviceNotFoundError, UsbTransport } from "@t48/core";
import { nodeUsbBackend } from "@t48/core/usb-node";

export async function smoke(): Promise<number> {
  const transport = new UsbTransport(nodeUsbBackend);
  try {
    await transport.open();
    await transport.close();
    console.log(JSON.stringify({ smoke: "ok", electron: process.versions.electron }));
    return 0;
  } catch (error) {
    const name = error instanceof Error ? error.name : "Unknown";
    const message = error instanceof Error ? error.message : String(error);
    console.log(JSON.stringify({ smoke: "error", kind: name, message }));
    return error instanceof DeviceBusyError || error instanceof DeviceNotFoundError ? 3 : 1;
  }
}
