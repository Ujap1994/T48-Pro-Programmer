import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PROFILE_SCHEMA,
  SimulatorTransport,
  createChipDatabase,
  describeImage,
  serializeProfile,
  type Profile,
  type ProfileAction,
  type SimulatorOptions,
} from "@t48/core";
import { readChipsFile } from "@t48/core/chips-file";
import { run } from "../src/run";

const db = createChipDatabase(
  readChipsFile(fileURLToPath(new URL("../../../data/chips.json", import.meta.url))),
);
const LC64 = "MICROCHIP memory/24LC64";
const listed = db.chips.find((c) => c.support === "listed")!;
const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);
const inverted = Uint8Array.from(marker, (b) => b ^ 0xff);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "t48-job-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function cli(args: string[], sim: SimulatorOptions = {}) {
  const transport = new SimulatorTransport(sim);
  let stdout = "";
  let stderr = "";
  const code = await run(
    args,
    { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) },
    { createTransport: () => transport },
  );
  return { code, stdout, stderr, sim: transport, json: () => JSON.parse(stdout) };
}

/** Writes an image and a profile for it into `dir`; returns the profile path. */
async function profileFile(
  action: ProfileAction,
  options: { chipId?: string; image?: Uint8Array; relative?: boolean; extra?: object } = {},
): Promise<{ profilePath: string; imagePath: string }> {
  const imagePath = join(dir, "image.bin");
  const profile: Profile = {
    schema: PROFILE_SCHEMA,
    name: "Clock firmware",
    chipId: options.chipId ?? LC64,
    action,
  };
  if (action !== "read") {
    await writeFile(imagePath, options.image ?? marker);
    const { image } = await describeImage(imagePath);
    profile.image = options.relative ? { ...image, path: "image.bin" } : image;
  }
  const profilePath = join(dir, "clock.t48-profile.json");
  await writeFile(profilePath, JSON.stringify({ ...profile, ...options.extra }));
  return { profilePath, imagePath };
}

describe("t48 job", () => {
  it("runs a write profile: verified, with an automatic backup", async () => {
    const { profilePath } = await profileFile("write");
    const backups = join(dir, "backups");
    const r = await cli(["job", profilePath, "--backup-dir", backups, "--simulator", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({
      ok: true,
      command: "job",
      profile: "Clock firmware",
      action: "write",
      verified: true,
    });
    expect(Buffer.from(r.sim.contents()).equals(Buffer.from(marker))).toBe(true);
    expect((await readdir(backups)).filter((n) => n.endsWith(".bin"))).toHaveLength(1);
  });

  it("--dry-run checks a write profile and writes nothing", async () => {
    const { profilePath } = await profileFile("write");
    const r = await cli(["job", profilePath, "--dry-run", "--simulator", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ ok: true, dryRun: true });
    expect(r.sim.contents().every((b) => b === 0xff)).toBe(true);
  });

  it("a verify profile exits 0 on a match and 5 on a mismatch", async () => {
    const { profilePath } = await profileFile("verify");
    expect((await cli(["job", profilePath, "--simulator"], { contents: marker })).code).toBe(0);
    const bad = await cli(["job", profilePath, "--simulator", "--json"]); // blank chip
    expect(bad.code).toBe(5);
    expect(bad.json()).toMatchObject({ ok: false, firstMismatch: 0 });
  });

  it("a read profile writes --out; without --out it is a usage error", async () => {
    const { profilePath } = await profileFile("read");
    const out = join(dir, "dump.bin");
    const r = await cli(["job", profilePath, "--out", out, "--simulator", "--json"], {
      contents: marker,
    });
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ ok: true, action: "read", bytes: 8192 });
    expect(Buffer.from(await readFile(out)).equals(Buffer.from(marker))).toBe(true);
    const missing = await cli(["job", profilePath, "--simulator", "--json"]);
    expect(missing.code).toBe(2);
    expect(missing.json().error.message).toContain("--out");
  });

  it("refuses a changed image (exit 2) unless --accept-changed, and then uses the new file", async () => {
    const { profilePath, imagePath } = await profileFile("write");
    await writeFile(imagePath, inverted); // rebuilt after the profile was saved
    const backups = join(dir, "backups");
    const refused = await cli([
      "job",
      profilePath,
      "--backup-dir",
      backups,
      "--simulator",
      "--json",
    ]);
    expect(refused.code).toBe(2);
    expect(refused.json().error.code).toBe("PROFILE_IMAGE_CHANGED");
    expect(refused.sim.contents().every((b) => b === 0xff)).toBe(true);
    expect(await readdir(backups).catch(() => [])).toEqual([]);

    const accepted = await cli([
      "job",
      profilePath,
      "--accept-changed",
      "--backup-dir",
      backups,
      "--simulator",
    ]);
    expect(accepted.code).toBe(0);
    expect(Buffer.from(accepted.sim.contents()).equals(Buffer.from(inverted))).toBe(true);
  });

  it("a missing image exits 2 and touches nothing", async () => {
    const { profilePath, imagePath } = await profileFile("write");
    await rm(imagePath);
    const r = await cli(["job", profilePath, "--simulator", "--json"]);
    expect(r.code).toBe(2);
    expect(r.json().error.code).toBe("PROFILE_IMAGE_MISSING");
    expect(r.sim.contents().every((b) => b === 0xff)).toBe(true);
  });

  it("resolves a relative image path against the profile's folder", async () => {
    await mkdir(join(dir, "elsewhere"));
    const { profilePath } = await profileFile("verify", { relative: true });
    const r = await cli(["job", profilePath, "--simulator"], { contents: marker });
    expect(r.code).toBe(0);
  });

  it("never accepts force: neither in the profile nor on the command line", async () => {
    const withForce = await profileFile("write", { extra: { force: true } });
    const a = await cli(["job", withForce.profilePath, "--simulator", "--json"]);
    expect(a.code).toBe(2);
    expect(a.json().error.message).toMatch(/force/);
    expect(a.sim.contents().every((b) => b === 0xff)).toBe(true);
    const plain = await profileFile("write");
    const b = await cli(["job", plain.profilePath, "--force", "--simulator", "--json"]);
    expect(b.code).toBe(2);
    expect(b.sim.contents().every((x) => x === 0xff)).toBe(true);
  });

  it("refuses a chip this version cannot program, and an image of the wrong size", async () => {
    const unsupported = await profileFile("read", { chipId: listed.id });
    const a = await cli([
      "job",
      unsupported.profilePath,
      "--out",
      join(dir, "x"),
      "--simulator",
      "--json",
    ]);
    expect(a.code).toBe(2);
    expect(a.json().error.code).toBe("UNSUPPORTED_CHIP");
    const small = await profileFile("write", { image: new Uint8Array(100) });
    const b = await cli(["job", small.profilePath, "--simulator", "--json"]);
    expect(b.code).toBe(2);
    expect(b.json().error.code).toBe("SIZE_MISMATCH");
    expect(b.sim.contents().every((x) => x === 0xff)).toBe(true);
  });

  it("explains a missing or broken profile file", async () => {
    expect((await cli(["job", "--simulator"])).code).toBe(2);
    expect((await cli(["job", join(dir, "nope.json"), "--simulator"])).code).toBe(2);
    const broken = join(dir, "broken.json");
    await writeFile(broken, "{nope");
    const r = await cli(["job", broken, "--simulator", "--json"]);
    expect(r.code).toBe(2);
    expect(r.json().error.code).toBe("PROFILE_INVALID");
  });

  it("runs a profile exactly as the app saves it", async () => {
    const { image } = await describeImage((await profileFile("write")).imagePath);
    const saved = serializeProfile({
      schema: PROFILE_SCHEMA,
      name: "From the app",
      chipId: LC64,
      action: "write",
      image,
      lastRun: { at: "2026-12-20T10:00:00.000Z", ok: true },
    });
    const path = join(dir, "saved.json");
    await writeFile(path, saved);
    const r = await cli(["job", path, "--backup-dir", join(dir, "b"), "--simulator"]);
    expect(r.code).toBe(0);
  });
});
