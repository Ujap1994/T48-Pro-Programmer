import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { SimulatorTransport, createChipDatabase, type SimulatorOptions } from "@t48/core";
import { readChipsFile } from "@t48/core/chips-file";
import { run } from "../src/run";

const LC64 = "MICROCHIP memory/24LC64";
const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "t48-cli-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Runs the CLI in-process against one simulated programmer. */
async function cli(args: string[], sim: SimulatorOptions = {}) {
  const transport = new SimulatorTransport(sim);
  let stdout = "";
  let stderr = "";
  const code = await run(
    args,
    { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) },
    {
      createTransport: () => transport,
    },
  );
  return { code, stdout, stderr, sim: transport, json: () => JSON.parse(stdout) };
}

/** Like `cli`, but the simulated programmer answers the ID of the chip that is "inserted" (as main.ts does). */
async function cliFor(chipId: string, args: string[]) {
  const chips = createChipDatabase(
    readChipsFile(fileURLToPath(new URL("../../../data/chips.json", import.meta.url))),
  );
  const chip = chips.get(chipId)!;
  let stdout = "";
  let stderr = "";
  const code = await run(
    args,
    { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) },
    {
      createTransport: ({ chip: inserted }) => {
        const transport = new SimulatorTransport();
        transport.insert(inserted ?? chip);
        return transport;
      },
    },
  );
  return { code, stdout, stderr, json: () => JSON.parse(stdout) };
}

describe("t48 chips / info / devices", () => {
  it("searches the chip list and prints one JSON object with --json", async () => {
    const r = await cli(["chips", "24lc64", "--json"]);
    expect(r.code).toBe(0);
    expect(r.stdout.trim().split("\n")).toHaveLength(1);
    expect(r.json().chips.map((c: { id: string }) => c.id)).toContain(LC64);
  });

  it("reports the connected programmer without identifiers", async () => {
    const r = await cli(["info", "--simulator", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ ok: true, device: { model: "T48", firmware: "00.1.35" } });
    expect(r.stdout).not.toMatch(/serial/i);
  });

  it("lists the simulated device", async () => {
    const r = await cli(["devices", "--simulator", "--json"]);
    expect(r.json().devices).toHaveLength(1);
  });

  it("speaks German with --lang de", async () => {
    const r = await cli(["info", "--simulator", "--lang", "de"]);
    expect(r.stdout).toMatch(/Spannung/);
  });
});

describe("t48 read", () => {
  it("writes exactly the chip size to the output file", async () => {
    const out = join(dir, "dump.bin");
    const r = await cli(["read", "--chip", LC64, "--out", out, "--simulator", "--json"], {
      contents: marker,
    });
    expect(r.code).toBe(0);
    expect(Buffer.from(await readFile(out)).equals(Buffer.from(marker))).toBe(true);
    expect(r.json()).toMatchObject({ ok: true, bytes: 8192 });
  });

  it("asks for a manufacturer when a plain name is ambiguous", async () => {
    const r = await cli([
      "read",
      "--chip",
      "24LC64",
      "--out",
      join(dir, "x.bin"),
      "--simulator",
      "--json",
    ]);
    expect(r.code).toBe(2);
    expect(r.json().error.message).toContain(LC64);
  });

  it("exits 6 on over-current and 3 when the programmer is busy", async () => {
    const out = join(dir, "x.bin");
    expect(
      (
        await cli(["read", "--chip", LC64, "--out", out, "--simulator"], {
          faults: { overcurrent: true },
        })
      ).code,
    ).toBe(6);
    expect(
      (await cli(["read", "--chip", LC64, "--out", out, "--simulator"], { faults: { busy: true } }))
        .code,
    ).toBe(3);
  });
});

describe("t48 write / verify", () => {
  it("refuses a file of the wrong size, names both sizes, and writes nothing", async () => {
    const file = join(dir, "short.bin");
    await writeFile(file, new Uint8Array(8191));
    const r = await cli([
      "write",
      "--chip",
      LC64,
      "--in",
      file,
      "--backup-dir",
      dir,
      "--simulator",
      "--json",
    ]);
    expect(r.code).toBe(2);
    expect(r.json().error.message).toContain("8192");
    expect(r.json().error.message).toContain("8191");
    expect(r.sim.contents().every((b) => b === 0xff)).toBe(true);
  });

  it("writes, verifies and reports the automatic backup", async () => {
    const file = join(dir, "marker.bin");
    await writeFile(file, marker);
    const backups = join(dir, "backups");
    const r = await cli([
      "write",
      "--chip",
      LC64,
      "--in",
      file,
      "--backup-dir",
      backups,
      "--simulator",
      "--json",
    ]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ ok: true, verified: true });
    expect(r.json().backup).toMatch(/^24LC64_\d{8}-\d{6}\.bin$/);
    // The backup comes with a small metadata file (t48-dump/1) for the history.
    const files = (await readdir(backups)).sort();
    expect(files).toEqual([r.json().backup, r.json().backup.replace(/\.bin$/, ".json")]);
    expect(Buffer.from(r.sim.contents()).equals(Buffer.from(marker))).toBe(true);
  });

  it("--dry-run checks everything but writes nothing", async () => {
    const file = join(dir, "marker.bin");
    await writeFile(file, marker);
    const r = await cli([
      "write",
      "--chip",
      LC64,
      "--in",
      file,
      "--dry-run",
      "--backup-dir",
      dir,
      "--simulator",
      "--json",
    ]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ ok: true, dryRun: true });
    expect(r.json().preflight.checks.map((c: { id: string }) => c.id)).toContain("contacts");
    expect(r.sim.contents().every((b) => b === 0xff)).toBe(true);
    expect(await readdir(dir)).toEqual(["marker.bin"]);
  });

  it("exits 4 when a safety check fails (chip family only listed)", async () => {
    const db = createChipDatabase(
      readChipsFile(fileURLToPath(new URL("../../../data/chips.json", import.meta.url))),
    );
    const listed = db.chips.find(
      (c) => c.support === "listed" && c.codeSize > 0 && c.codeSize <= 0x100000,
    )!;
    const file = join(dir, "any.bin");
    await writeFile(file, new Uint8Array(listed.codeSize));
    const r = await cli([
      "write",
      "--chip",
      listed.id,
      "--in",
      file,
      "--backup-dir",
      dir,
      "--simulator",
      "--json",
    ]);
    expect(r.code).toBe(4);
    expect(r.json().error.code).toBe("PREFLIGHT_FAILED");
    expect(r.sim.contents()).toHaveLength(0);
  });

  it("verify exits 5 and reports the first differing address", async () => {
    const file = join(dir, "other.bin");
    const other = Uint8Array.from(marker);
    other[300] = (other[300] ?? 0) ^ 0xff;
    await writeFile(file, other);
    const r = await cli(["verify", "--chip", LC64, "--in", file, "--simulator", "--json"], {
      contents: marker,
    });
    expect(r.code).toBe(5);
    expect(r.json()).toMatchObject({ ok: false, firstMismatch: 300 });
  });

  it("verify succeeds on identical data", async () => {
    const file = join(dir, "same.bin");
    await writeFile(file, marker);
    expect(
      (await cli(["verify", "--chip", LC64, "--in", file, "--simulator"], { contents: marker }))
        .code,
    ).toBe(0);
  });
});

describe("usage errors", () => {
  it("rejects an unknown command and a missing option with exit code 2", async () => {
    expect((await cli(["frobnicate"])).code).toBe(2);
    expect((await cli(["read", "--simulator"])).code).toBe(2);
    expect((await cli([])).code).toBe(2);
  });
});

describe("t48 read of a trace-verified chip and the chip ID", () => {
  const SST = "SST/SST37VF512"; // a flash with the ID 0xBFC4: readable, not writable
  const find = async (name: string) => {
    const r = await cli(["chips", name, "--json", "--limit", "50"]);
    return (r.json().chips as { id: string }[]).find((c) => c.id.endsWith(`/${name}`))?.id;
  };

  it("lists the support level, so trace-verified chips can be filtered", async () => {
    const r = await cli(["chips", "SST37VF512", "--support", "trace-verified", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().chips.length).toBeGreaterThan(0);
  });

  it("reads the chip when its ID matches (the simulator is told which chip is inserted)", async () => {
    const id = (await find("SST37VF512")) ?? SST;
    const out = join(dir, "sst.bin");
    const r = await cliFor(id, ["read", "--chip", id, "--out", out, "--simulator", "--json"]);
    expect(r.code).toBe(0);
    expect((await readFile(out)).length).toBe(65536);
  });

  it("refuses with exit code 4 when another chip is inserted, and writes no file", async () => {
    const id = (await find("SST37VF512")) ?? SST;
    const out = join(dir, "sst.bin");
    const r = await cli(["read", "--chip", id, "--out", out, "--simulator", "--json"], {
      id: { value: 0x1234 },
    });
    expect(r.code).toBe(4);
    expect(r.json()).toMatchObject({ ok: false, error: { code: "CHIP_ID_MISMATCH" } });
    expect(r.json().error.message).toMatch(/0xBFC4/);
    await expect(readFile(out)).rejects.toThrow();
  });

  it("--ignore-chip-id reads anyway, like the reference tool's -y", async () => {
    const id = (await find("SST37VF512")) ?? SST;
    const out = join(dir, "sst.bin");
    const r = await cli(
      ["read", "--chip", id, "--out", out, "--ignore-chip-id", "--simulator", "--json"],
      { id: { value: 0x1234 } },
    );
    expect(r.code).toBe(0);
    expect((await readFile(out)).length).toBe(65536);
  });

  it("writing a read-only chip is refused (exit 2) before anything is sent", async () => {
    const id = (await find("SST37VF512")) ?? SST;
    const file = join(dir, "in.bin");
    await writeFile(file, new Uint8Array(65536));
    const r = await cli(["write", "--chip", id, "--in", file, "--simulator", "--json"]);
    expect(r.code).toBe(4); // the pre-flight stops it: "can be read but not written yet"
    expect(JSON.stringify(r.json())).toMatch(/not written/);
  });
});
