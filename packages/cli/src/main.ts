import { SimulatorTransport, UsbTransport } from "@t48/core";
import { nodeUsbBackend } from "@t48/core/usb-node";
import { run } from "./run";

const abort = new AbortController();
process.on("SIGINT", () => abort.abort());

const code = await run(
  process.argv.slice(2),
  {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    progress: process.stderr.isTTY ? (text) => process.stderr.write(`\r${text}   `) : undefined,
  },
  {
    createTransport: ({ simulator }) =>
      simulator ? new SimulatorTransport() : new UsbTransport(nodeUsbBackend),
    signal: abort.signal,
    env: process.env,
  },
);
process.stdout.write("", () => process.exit(code));
