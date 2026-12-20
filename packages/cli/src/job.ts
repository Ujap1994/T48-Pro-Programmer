import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  ProfileError,
  checkImage,
  checkProfileForChip,
  checkWriteSize,
  parseProfile,
  type ChipDatabase,
  type ChipEntry,
  type Profile,
} from "@t48/core";
import { UsageError } from "./common";

/** A profile that must not run (broken, wrong chip, changed or missing image). Exit code 2. */
export class ProfileProblem extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ProfileProblem";
  }
}

export interface PreparedJob {
  profile: Profile;
  chip: ChipEntry;
  /** The image bytes of a write or verify profile, exactly as checked. */
  data?: Uint8Array;
}

/**
 * Reads a profile file and everything it needs, and refuses whatever must not run: a broken
 * file, an unknown or unsupported chip, an image that is missing, that changed since the profile
 * was saved (unless the caller accepts that), or that does not fit the chip.
 */
export async function prepareJob(
  file: string,
  chips: ChipDatabase,
  options: { acceptChanged: boolean },
): Promise<PreparedJob> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    throw new UsageError(`Cannot read the profile "${file}".`);
  }
  let profile: Profile;
  try {
    profile = parseProfile(text);
  } catch (error) {
    if (error instanceof ProfileError) throw new ProfileProblem("PROFILE_INVALID", error.message);
    throw error;
  }
  const chip = chips.get(profile.chipId);
  if (!chip) throw new ProfileProblem("UNKNOWN_CHIP", `Unknown chip "${profile.chipId}".`);
  const verdict = checkProfileForChip(profile, chip);
  if (!verdict.ok && verdict.code === "UNSUPPORTED_CHIP")
    throw new ProfileProblem(verdict.code, verdict.reason);
  if (!profile.image) return { profile, chip };

  const checked = await checkImage(profile.image, dirname(resolve(file)));
  if (checked.status === "missing") {
    throw new ProfileProblem(
      "PROFILE_IMAGE_MISSING",
      `The image file "${profile.image.path}" of this profile is missing.`,
    );
  }
  if (checked.status === "toolarge") {
    throw new ProfileProblem(
      "IMAGE_TOO_LARGE",
      `The image file "${profile.image.path}" is too large (${checked.size} bytes).`,
    );
  }
  if (checked.status === "changed" && !options.acceptChanged) {
    throw new ProfileProblem(
      "PROFILE_IMAGE_CHANGED",
      `The image file "${profile.image.path}" changed since the profile was saved ` +
        `(SHA-256 ${profile.image.sha256.slice(0, 8)}… is now ${checked.sha256.slice(0, 8)}…). ` +
        "Run again with --accept-changed to use the file as it is now.",
    );
  }
  const fit = checkWriteSize(chip, checked.data.length);
  if (!fit.ok) throw new ProfileProblem("SIZE_MISMATCH", fit.reason);
  return { profile, chip, data: checked.data };
}
