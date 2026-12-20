import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { preflight, PreflightFailedError } from "../../src/safety/checks";
import { SimulatorTransport } from "../../src/simulator/simulator";
import { T48Device } from "../../src/t48/device";
import { ReplayTransport } from "../../src/transport/replay";
import { parseTrace } from "../../src/transport/trace";
import { Recorder } from "../helpers/recorder";

const fixture = parseTrace(
  readFileSync(
    fileURLToPath(new URL("../fixtures/read-24lc64.trace.jsonl", import.meta.url)),
    "utf8",
  ),
);
const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../../data/chips.json", import.meta.url))),
);
const connect = (patch?: (b: Buffer) => void) => {
  const entries = fixture.entries.slice(0, 2).map((e) => ({ ...e }));
  if (patch) {
    const bytes = Buffer.from(entries[1]!.hex, "hex");
    patch(bytes);
    entries[1]!.hex = bytes.toString("hex");
  }
  return T48Device.connect(new ReplayTransport(entries));
};
const status = (report: Awaited<ReturnType<typeof preflight>>, id: string) =>
  report.checks.find((c) => c.id === id)?.status;

describe("preflight", () => {
  it("never reports contact or orientation as passed: no such check exists for the T48 yet", async () => {
    const report = await preflight(await connect(), db.get("MICROCHIP memory/24LC64")!);
    expect(status(report, "contacts")).toBe("skipped");
    expect(status(report, "orientation")).toBe("skipped");
    expect(report.checks.find((c) => c.id === "contacts")?.message).toMatch(/insertion/i);
  });

  it("defers the over-current check to the moment the chip is powered", async () => {
    const report = await preflight(await connect(), db.get("MICROCHIP memory/24LC64")!);
    expect(status(report, "ovc")).toBe("deferred");
  });

  it("passes the hardware-verified chip and the verified firmware", async () => {
    const report = await preflight(await connect(), db.get("MICROCHIP memory/24LC64")!);
    expect(report.ok).toBe(true);
    expect(status(report, "chip-support")).toBe("pass");
    expect(status(report, "device")).toBe("pass");
  });

  it("warns for an experimental chip and for a firmware that was not verified", async () => {
    const experimental = db.chips.find((c) => c.support === "experimental")!;
    const report = await preflight(await connect((b) => (b[4] = 36)), experimental);
    expect(report.ok).toBe(true);
    expect(status(report, "chip-support")).toBe("warn");
    expect(status(report, "device")).toBe("warn");
  });

  it("fails for a chip family that is only listed", async () => {
    const listed = db.chips.find((c) => c.support === "listed")!;
    const report = await preflight(await connect(), listed);
    expect(report.ok).toBe(false);
    expect(status(report, "chip-support")).toBe("fail");
  });

  it("skips the chip-ID comparison for chips without an ID", async () => {
    const report = await preflight(await connect(), db.get("MICROCHIP memory/24LC64")!);
    expect(status(report, "chip-id")).toBe("skipped");
  });

  it("carries its report in PreflightFailedError", async () => {
    const report = await preflight(
      await connect(),
      db.chips.find((c) => c.support === "listed")!,
    );
    const error = new PreflightFailedError(report);
    expect(error.report).toBe(report);
    expect(error.message).toMatch(/chip-support/);
  });
});

describe("preflight and the chip ID", () => {
  const sst = db.chips.find((c) => c.name === "SST37VF512")!; // read-only chip with ID 0xBFC4
  const at25 = db.chips.find((c) => c.name === "AT25010")!; // read-only chip without an ID
  const sim = async (id: number) => {
    const transport = new SimulatorTransport({ id: { value: id } });
    const recorder = new Recorder(transport);
    return { device: await T48Device.connect(recorder), recorder, transport };
  };
  const writeable = { ...db.get("MICROCHIP memory/24LC64")!, chipId: 0xa1b2, flags: 0x20 };

  it("compares the ID with the chip in the socket and passes when they match", async () => {
    const { device, recorder, transport } = await sim(0xa1b2);
    const report = await preflight(device, writeable);
    expect(status(report, "chip-id")).toBe("pass");
    expect(report.checks.find((c) => c.id === "chip-id")?.message).toContain("0xA1B2");
    expect(recorder.commands()).toEqual([0x00, 0x03, 0x39, 0x05, 0x04]);
    expect(transport.powered).toBe(false);
  });

  it("fails, naming both IDs, when another chip (or none) is in the socket", async () => {
    const { device } = await sim(0x1234);
    const report = await preflight(device, writeable);
    expect(report.ok).toBe(false);
    expect(status(report, "chip-id")).toBe("fail");
    const message = report.checks.find((c) => c.id === "chip-id")!.message;
    expect(message).toContain("0xA1B2");
    expect(message).toContain("0x1234");
  });

  it("does not power a chip it cannot handle just to read its ID", async () => {
    const { device, recorder } = await sim(0xbfc4);
    const report = await preflight(device, sst); // writing a read-only chip
    expect(status(report, "chip-support")).toBe("fail");
    expect(report.checks.find((c) => c.id === "chip-support")?.message).toMatch(/not written/);
    expect(status(report, "chip-id")).toBe("skipped");
    expect(recorder.commands()).toEqual([0x00]);
  });

  it("for a read, a trace-verified chip warns (never tested on this hardware) and its ID is compared", async () => {
    const { device } = await sim(0xbfc4);
    const report = await preflight(device, sst, { operation: "read" });
    expect(report.ok).toBe(true);
    expect(status(report, "chip-support")).toBe("warn");
    expect(status(report, "chip-id")).toBe("pass");
  });

  it("an ignored ID check is a visible warning, and the chip is not powered for it", async () => {
    const { device, recorder } = await sim(0x1234);
    const report = await preflight(device, sst, { operation: "read", chipId: "ignore" });
    expect(report.ok).toBe(true);
    expect(status(report, "chip-id")).toBe("warn");
    expect(recorder.commands()).toEqual([0x00]);
  });

  it("a chip without an ID is skipped and the chip is not powered", async () => {
    const { device, recorder } = await sim(0);
    const report = await preflight(device, at25, { operation: "read" });
    expect(status(report, "chip-id")).toBe("skipped");
    expect(recorder.commands()).toEqual([0x00]);
  });
});
