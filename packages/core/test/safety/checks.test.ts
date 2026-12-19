import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { preflight, PreflightFailedError } from "../../src/safety/checks";
import { T48Device } from "../../src/t48/device";
import { ReplayTransport } from "../../src/transport/replay";
import { parseTrace } from "../../src/transport/trace";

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
