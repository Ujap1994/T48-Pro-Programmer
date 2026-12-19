/**
 * Phase 0 gate harness. Replaced by the real main process in plan Task 12.
 *
 * With T48_SMOKE=1 it opens and releases the programmer once (no commands are
 * sent), prints one JSON line and exits. This proves that the native USB
 * module loads and can claim the device inside Electron, both when started
 * from source and from a packaged app.
 */
import { app } from "electron";
import { DeviceBusyError, DeviceNotFoundError, UsbTransport } from "@t48/core";
import { nodeUsbBackend } from "@t48/core/usb-node";

async function smoke(): Promise<number> {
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

void app.whenReady().then(async () => {
  if (process.env.T48_SMOKE === "1") {
    app.exit(await smoke());
  } else {
    app.quit();
  }
});
