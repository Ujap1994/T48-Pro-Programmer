import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BootloaderModeError, NotAT48Error } from "../../src/t48/errors";
import { T48Device } from "../../src/t48/device";
import { DeviceBusyError, type Transport } from "../../src/transport/transport";
import { ReplayTransport } from "../../src/transport/replay";
import { parseTrace } from "../../src/transport/trace";

const fixture = parseTrace(
  readFileSync(
    fileURLToPath(new URL("../fixtures/read-24lc64.trace.jsonl", import.meta.url)),
    "utf8",
  ),
);
const versionOnly = (patch?: (bytes: Buffer) => void) => {
  const entries = fixture.entries.slice(0, 2).map((e) => ({ ...e }));
  if (patch) {
    const bytes = Buffer.from(entries[1]!.hex, "hex");
    patch(bytes);
    entries[1]!.hex = bytes.toString("hex");
  }
  return new ReplayTransport(entries);
};

describe("T48Device.connect", () => {
  it("reads the programmer info once and exposes it without identifiers", async () => {
    const device = await T48Device.connect(versionOnly());
    expect(device.info).toMatchObject({ model: "T48", firmware: "00.1.35", bootloader: false });
    expect(JSON.stringify(device.info)).not.toMatch(/serial|code/i);
  });

  it("rejects another programmer model", async () => {
    await expect(T48Device.connect(versionOnly((b) => (b[6] = 5)))).rejects.toBeInstanceOf(
      NotAT48Error,
    );
  });

  it("refuses a programmer that runs its bootloader", async () => {
    await expect(T48Device.connect(versionOnly((b) => (b[4] = 0)))).rejects.toBeInstanceOf(
      BootloaderModeError,
    );
  });

  it("lets a busy interface surface as DeviceBusyError", async () => {
    const busy: Transport = {
      open: () => Promise.reject(new DeviceBusyError("busy")),
      close: async () => {},
      write: async () => {},
      read: async () => new Uint8Array(),
    };
    await expect(T48Device.connect(busy)).rejects.toBeInstanceOf(DeviceBusyError);
  });
});
