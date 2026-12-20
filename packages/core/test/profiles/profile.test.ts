import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PROFILE_SCHEMA,
  ProfileError,
  checkImage,
  checkProfileForChip,
  describeImage,
  parseProfile,
  serializeProfile,
  type Profile,
} from "../../src/profiles/profile";
import { hash } from "../../src/tools/checksum";
import { testChips } from "../helpers/chips";

const sha = (data: Uint8Array): string => hash("sha256", data);
const image = { path: "/tmp/fw.bin", size: 4, sha256: "a".repeat(64) };
const writeProfile: Profile = {
  schema: PROFILE_SCHEMA,
  name: "Clock firmware",
  chipId: "Microchip/24LC64",
  action: "write",
  image,
};
const text = (patch: Record<string, unknown>): string =>
  JSON.stringify({ ...writeProfile, ...patch });

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "t48-profile-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("parseProfile / serializeProfile", () => {
  it("parses a valid profile and round-trips through serialize", () => {
    const parsed = parseProfile(serializeProfile(writeProfile));
    expect(parsed).toEqual(writeProfile);
    const read = parseProfile(
      JSON.stringify({ schema: PROFILE_SCHEMA, name: " Read it ", chipId: "A/B", action: "read" }),
    );
    expect(read).toEqual({
      schema: PROFILE_SCHEMA,
      name: "Read it",
      chipId: "A/B",
      action: "read",
    });
  });

  it("keeps a valid last run and drops a broken one", () => {
    const good = { at: "2026-12-20T10:00:00.000Z", ok: true };
    expect(parseProfile(text({ lastRun: good })).lastRun).toEqual(good);
    expect(parseProfile(text({ lastRun: { at: "yesterday", ok: 1 } })).lastRun).toBeUndefined();
  });

  it.each([
    ["bad JSON", "{nope"],
    ["not an object", "[1]"],
    ["a wrong schema", text({ schema: "t48-profile/2" })],
    ["an unknown action", text({ action: "erase" })],
    ["an empty name", text({ name: "   " })],
    ["an 81-character name", text({ name: "x".repeat(81) })],
    ["a missing chip", text({ chipId: "" })],
    ["a bad sha256", text({ image: { ...image, sha256: "xyz" } })],
    ["a negative size", text({ image: { ...image, size: -1 } })],
    ["a fractional size", text({ image: { ...image, size: 1.5 } })],
    ["an empty path", text({ image: { ...image, path: "" } })],
  ])("rejects %s", (_name, input) => {
    expect(() => parseProfile(input)).toThrow(ProfileError);
  });

  it("write and verify need an image; read must not have one", () => {
    expect(() => parseProfile(text({ image: undefined }))).toThrow(/image/i);
    expect(() => parseProfile(text({ action: "verify", image: undefined }))).toThrow(/image/i);
    expect(() => parseProfile(text({ action: "read" }))).toThrow(/read/i);
  });

  it("rejects a profile that contains force: profiles cannot switch safety checks off", () => {
    expect(() => parseProfile(text({ force: true }))).toThrow(/force/);
    expect(() => parseProfile(text({ force: false }))).toThrow(/force/);
  });
});

describe("image checks", () => {
  it("describeImage reports size and sha256 of a file", async () => {
    const file = join(dir, "fw.bin");
    await writeFile(file, Uint8Array.from([1, 2, 3]));
    const { image: described, data } = await describeImage(file);
    expect(described).toEqual({ path: file, size: 3, sha256: sha(Uint8Array.from([1, 2, 3])) });
    expect([...data]).toEqual([1, 2, 3]);
  });

  it("checkImage: ok, changed (same path, new bytes) and missing", async () => {
    const file = join(dir, "fw.bin");
    await writeFile(file, Uint8Array.from([1, 2, 3]));
    const { image: described } = await describeImage(file);
    expect(await checkImage(described)).toMatchObject({ status: "ok", sha256: described.sha256 });
    await writeFile(file, Uint8Array.from([9, 9, 9]));
    const changed = await checkImage(described);
    expect(changed.status).toBe("changed");
    if (changed.status === "changed") {
      expect([...changed.data]).toEqual([9, 9, 9]);
      expect(changed.sha256).toBe(sha(Uint8Array.from([9, 9, 9])));
    }
    await rm(file);
    expect(await checkImage(described)).toEqual({ status: "missing" });
  });

  it("checkImage resolves a relative path against baseDir", async () => {
    await writeFile(join(dir, "fw.bin"), Uint8Array.from([5]));
    const relative = { path: "fw.bin", size: 1, sha256: sha(Uint8Array.from([5])) };
    expect((await checkImage(relative, dir)).status).toBe("ok");
    expect((await checkImage(relative, join(dir, "elsewhere"))).status).toBe("missing");
  });

  it("refuses to read a file above the size limit, when describing and when checking", async () => {
    const file = join(dir, "big.bin");
    await writeFile(file, new Uint8Array(11));
    await expect(describeImage(file, 10)).rejects.toMatchObject({ code: "IMAGE_TOO_LARGE" });
    expect((await describeImage(file, 11)).image.size).toBe(11);
    const stored = { path: file, size: 11, sha256: sha(new Uint8Array(11)) };
    expect(await checkImage(stored, undefined, 10)).toEqual({ status: "toolarge", size: 11 });
    expect((await checkImage(stored, undefined, 11)).status).toBe("ok");
  });

  it("describeImage names the problem for a file that cannot be read", async () => {
    await expect(describeImage(join(dir, "nope.bin"))).rejects.toMatchObject({
      code: "FILE_UNREADABLE",
    });
    await expect(describeImage(dir)).rejects.toMatchObject({ code: "FILE_UNREADABLE" });
  });

  it("a folder where the image should be counts as missing", async () => {
    expect(await checkImage({ path: dir, size: 1, sha256: "a".repeat(64) })).toEqual({
      status: "missing",
    });
  });
});

describe("checkProfileForChip", () => {
  const lc64 = testChips.get("Microchip/24LC64")!;
  const listed = testChips.get("Acme/FLASH1")!;

  it("accepts a profile whose image fits the chip", () => {
    const fits = { ...writeProfile, image: { ...image, size: 0x2000 } };
    expect(checkProfileForChip(fits, lc64)).toEqual({ ok: true });
    expect(checkProfileForChip({ ...fits, action: "verify" }, lc64)).toEqual({ ok: true });
    expect(
      checkProfileForChip(
        { schema: PROFILE_SCHEMA, name: "r", chipId: lc64.id, action: "read" },
        lc64,
      ),
    ).toEqual({ ok: true });
  });

  it("a read-only chip can be read and verified by a profile, but not written", () => {
    const readOnly = { ...lc64, support: "trace-verified" as const, canWrite: false };
    const sized = { ...image, size: 0x2000 };
    const base = { schema: PROFILE_SCHEMA, name: "r", chipId: readOnly.id } as const;
    expect(checkProfileForChip({ ...base, action: "read" }, readOnly)).toEqual({ ok: true });
    expect(checkProfileForChip({ ...base, action: "verify", image: sized }, readOnly)).toEqual({
      ok: true,
    });
    expect(checkProfileForChip({ ...base, action: "write", image: sized }, readOnly)).toMatchObject(
      {
        ok: false,
        code: "UNSUPPORTED_CHIP",
        reason: expect.stringContaining("not written"),
      },
    );
  });

  it("refuses listed chips for every action", () => {
    expect(listed.support).toBe("listed");
    for (const action of ["read", "write", "verify"] as const) {
      const profile: Profile = {
        schema: PROFILE_SCHEMA,
        name: "x",
        chipId: listed.id,
        action,
        ...(action === "read" ? {} : { image: { ...image, size: 0x100 } }),
      };
      expect(checkProfileForChip(profile, listed)).toMatchObject({
        ok: false,
        code: "UNSUPPORTED_CHIP",
      });
    }
  });

  it("refuses write and verify images whose size does not fit the chip", () => {
    expect(checkProfileForChip(writeProfile, lc64)).toMatchObject({
      ok: false,
      code: "SIZE_MISMATCH",
    });
  });
});
