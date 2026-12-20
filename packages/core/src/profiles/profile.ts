import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { checkWriteSize } from "../chips/database";
import type { ChipEntry } from "../chips/types";
import { hash } from "../tools/checksum";

/** Schema tag of a profile file. */
export const PROFILE_SCHEMA = "t48-profile/1";

export type ProfileAction = "read" | "write" | "verify";

/** The file a `write` or `verify` profile works with: path, size and SHA-256 when it was saved. */
export interface ProfileImage {
  path: string;
  size: number;
  sha256: string;
}

export interface Profile {
  schema: typeof PROFILE_SCHEMA;
  name: string;
  chipId: string;
  action: ProfileAction;
  image?: ProfileImage;
  lastRun?: { at: string; ok: boolean };
}

/** The most an image file may have: far above every chip this version can program. */
export const MAX_IMAGE_BYTES = 64 * 1024 * 1024;

export class ProfileError extends Error {
  constructor(
    message: string,
    /** `PROFILE_INVALID`, `FILE_UNREADABLE` or `IMAGE_TOO_LARGE`. */
    readonly code: string = "PROFILE_INVALID",
  ) {
    super(message);
    this.name = "ProfileError";
  }
}

const MAX_NAME = 80;
const MAX_PATH = 4096;

function parseImage(raw: unknown): ProfileImage {
  if (typeof raw !== "object" || raw === null) throw new ProfileError("The image is invalid.");
  const r = raw as Record<string, unknown>;
  if (typeof r.path !== "string" || r.path.length === 0 || r.path.length > MAX_PATH)
    throw new ProfileError("The image path is invalid.");
  if (typeof r.size !== "number" || !Number.isSafeInteger(r.size) || r.size < 0)
    throw new ProfileError("The image size is invalid.");
  if (typeof r.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(r.sha256))
    throw new ProfileError("The image checksum is invalid.");
  return { path: r.path, size: r.size, sha256: r.sha256 };
}

/**
 * Reads a profile file. Strict on purpose: a profile drives writes, so anything unexpected is an
 * error, and a profile can never carry `force` (it cannot switch safety checks off).
 */
export function parseProfile(text: string): Profile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProfileError("The profile is not valid JSON.");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new ProfileError("The profile must be a JSON object.");
  const r = raw as Record<string, unknown>;
  if (r.schema !== PROFILE_SCHEMA)
    throw new ProfileError(`Unsupported profile schema (expected ${PROFILE_SCHEMA}).`);
  if ("force" in r)
    throw new ProfileError("A profile cannot contain force: safety checks cannot be switched off.");
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (name.length === 0 || name.length > MAX_NAME)
    throw new ProfileError(`The name must have 1 to ${MAX_NAME} characters.`);
  if (typeof r.chipId !== "string" || r.chipId.length === 0 || r.chipId.length > 200)
    throw new ProfileError("The chip is missing.");
  if (r.action !== "read" && r.action !== "write" && r.action !== "verify")
    throw new ProfileError("The action must be read, write or verify.");
  const profile: Profile = { schema: PROFILE_SCHEMA, name, chipId: r.chipId, action: r.action };
  if (r.action === "read") {
    if (r.image !== undefined) throw new ProfileError("A read profile must not have an image.");
  } else {
    if (r.image === undefined) throw new ProfileError(`A ${r.action} profile needs an image.`);
    profile.image = parseImage(r.image);
  }
  const run = r.lastRun as Record<string, unknown> | undefined;
  if (
    typeof run === "object" &&
    run !== null &&
    typeof run.at === "string" &&
    !Number.isNaN(Date.parse(run.at)) &&
    typeof run.ok === "boolean"
  ) {
    profile.lastRun = { at: run.at, ok: run.ok };
  }
  return profile;
}

export function serializeProfile(profile: Profile): string {
  return `${JSON.stringify(profile, null, 2)}\n`;
}

/** The size of a regular file, or `undefined` when it is not there, not a file, or not readable. */
async function fileSize(path: string): Promise<number | undefined> {
  try {
    const info = await stat(path);
    return info.isFile() ? info.size : undefined;
  } catch {
    return undefined;
  }
}

/** Reads a file and describes it for a profile. Refuses what cannot be read and what is too large. */
export async function describeImage(
  path: string,
  maxBytes = MAX_IMAGE_BYTES,
): Promise<{ image: ProfileImage; data: Uint8Array }> {
  const size = await fileSize(path);
  if (size === undefined) throw new ProfileError("The file cannot be read.", "FILE_UNREADABLE");
  if (size > maxBytes)
    throw new ProfileError(`The file is larger than ${maxBytes} bytes.`, "IMAGE_TOO_LARGE");
  let data: Uint8Array;
  try {
    data = new Uint8Array(await readFile(path));
  } catch {
    throw new ProfileError("The file cannot be read.", "FILE_UNREADABLE");
  }
  return { image: { path, size: data.length, sha256: hash("sha256", data) }, data };
}

export type ImageCheck =
  | { status: "ok" | "changed"; data: Uint8Array; sha256: string }
  | { status: "toolarge"; size: number }
  | { status: "missing" };

/**
 * Looks at the image as it is now. `changed` means the file exists but is not what the profile
 * was saved with; nothing is written for a changed or missing image without a decision.
 * A file above `maxBytes` is not read at all (`toolarge`).
 * A relative path is resolved against `baseDir` (the folder of the profile file).
 */
export async function checkImage(
  image: ProfileImage,
  baseDir?: string,
  maxBytes = MAX_IMAGE_BYTES,
): Promise<ImageCheck> {
  const path = resolve(baseDir ?? process.cwd(), image.path);
  const size = await fileSize(path);
  if (size === undefined) return { status: "missing" }; // not there, a folder, or not readable
  if (size > maxBytes) return { status: "toolarge", size };
  let data: Uint8Array;
  try {
    data = new Uint8Array(await readFile(path));
  } catch {
    return { status: "missing" };
  }
  const sha256 = hash("sha256", data);
  return { status: sha256 === image.sha256 ? "ok" : "changed", data, sha256 };
}

/** Can this profile be used with this chip? Listed-only chips cannot do anything yet. */
export function checkProfileForChip(
  profile: Profile,
  chip: ChipEntry,
): { ok: true } | { ok: false; code: "UNSUPPORTED_CHIP" | "SIZE_MISMATCH"; reason: string } {
  if (!chip.canRead) {
    return {
      ok: false,
      code: "UNSUPPORTED_CHIP",
      reason: `${chip.name} is only listed: this version cannot program it yet.`,
    };
  }
  if (profile.action === "write" && !chip.canWrite) {
    return {
      ok: false,
      code: "UNSUPPORTED_CHIP",
      reason: `${chip.name} can be read but not written yet: only I2C EEPROMs (24Cxx) can be written in this version.`,
    };
  }
  if (profile.image) {
    const fit = checkWriteSize(chip, profile.image.size);
    if (!fit.ok) return { ok: false, code: "SIZE_MISMATCH", reason: fit.reason };
  }
  return { ok: true };
}
