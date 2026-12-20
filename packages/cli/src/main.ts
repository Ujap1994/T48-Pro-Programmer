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
    createTransport: ({ simulator, chip }) => {
      if (!simulator) return new UsbTransport(nodeUsbBackend);
      const transport = new SimulatorTransport();
      if (chip) transport.insert(chip); // the simulated socket holds the chip of the command
      return transport;
    },
    signal: abort.signal,
    env: process.env,
  },
);
process.stdout.write("", () => process.exit(code));
