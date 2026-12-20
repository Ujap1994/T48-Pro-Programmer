import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  PROFILE_SCHEMA,
  checkImage,
  checkProfileForChip,
  checkWriteSize,
  describeImage,
  parseProfile,
  serializeProfile,
  type ChipDatabase,
  type ImageCheck,
  type Profile,
  type ProfileAction,
} from "@t48/core";
import type { ProfileCreateRequest, ProfileCreateResult, ProfileView } from "../shared/api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_NAME = 80;
const ACTIONS: readonly ProfileAction[] = ["read", "write", "verify"];

/** Profile ids are UUIDs, so an id can never name anything but a file in the profiles folder. */
export function isProfileId(id: unknown): id is string {
  return typeof id === "string" && UUID.test(id);
}

const cleanName = (name: unknown): string | undefined => {
  const trimmed = typeof name === "string" ? name.trim() : "";
  return trimmed.length > 0 && trimmed.length <= MAX_NAME ? trimmed : undefined;
};

export interface ProfileServiceDeps {
  /** Where the profile files live (`<uuid>.json`). */
  dir: string;
  chips: ChipDatabase;
  /** Shows the "open file" dialog; `null` when cancelled. The renderer never supplies a path. */
  pickOpenPath(): Promise<string | null>;
  /** Shows the "save file" dialog; `null` when cancelled. */
  pickSavePath(suggestedName: string): Promise<string | null>;
  now?(): Date;
}

const fail = (code: string, message: string): ProfileCreateResult => ({ ok: false, code, message });

/**
 * Profiles ("jobs"): chip + action + image file, stored as small JSON files. The image is kept as
 * path + size + SHA-256 so a file that changed (or vanished) since saving is noticed before
 * anything is written.
 */
export class ProfileService {
  constructor(private readonly deps: ProfileServiceDeps) {}

  private file(id: string): string {
    return join(this.deps.dir, `${id}.json`);
  }

  private async read(id: unknown): Promise<Profile | null> {
    if (!isProfileId(id)) return null;
    try {
      return parseProfile(await readFile(this.file(id), "utf8"));
    } catch {
      return null;
    }
  }

  private async save(id: string, profile: Profile): Promise<void> {
    await mkdir(this.deps.dir, { recursive: true });
    const temp = `${this.file(id)}.tmp`;
    await writeFile(temp, serializeProfile(profile));
    await rename(temp, this.file(id));
  }

  /** Looks at the image and the chip. A changed file is judged by its new size. */
  private async view(
    id: string,
    profile: Profile,
    checked?: ImageCheck,
  ): Promise<{ view: ProfileView; checked?: ImageCheck }> {
    const state = profile.image ? (checked ?? (await checkImage(profile.image))) : undefined;
    const chip = this.deps.chips.get(profile.chipId);
    let problem: ProfileView["problem"];
    if (!chip) {
      problem = { code: "UNKNOWN_CHIP", message: `Unknown chip "${profile.chipId}".` };
    } else {
      const actual =
        profile.image && state && state.status !== "missing"
          ? { ...profile, image: { ...profile.image, size: state.data.length } }
          : profile;
      const verdict = checkProfileForChip(actual, chip);
      if (!verdict.ok) problem = { code: verdict.code, message: verdict.reason };
    }
    return {
      view: { id, profile, image: state ? state.status : "none", ...(problem ? { problem } : {}) },
      checked: state,
    };
  }

  async list(): Promise<ProfileView[]> {
    let names: string[];
    try {
      names = await readdir(this.deps.dir);
    } catch {
      return [];
    }
    const views: ProfileView[] = [];
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -".json".length);
      const profile = await this.read(id);
      if (profile) views.push((await this.view(id, profile)).view);
    }
    return views.sort(
      (a, b) =>
        a.profile.name.toLowerCase().localeCompare(b.profile.name.toLowerCase()) ||
        a.id.localeCompare(b.id),
    );
  }

  async create(request: ProfileCreateRequest): Promise<ProfileCreateResult> {
    const name = cleanName(request.name);
    if (!name) return fail("INVALID_REQUEST", `The name must have 1 to ${MAX_NAME} characters.`);
    if (!ACTIONS.includes(request.action))
      return fail("INVALID_REQUEST", "The action must be read, write or verify.");
    const chip = this.deps.chips.get(request.chipId);
    if (!chip) return fail("UNKNOWN_CHIP", `Unknown chip "${request.chipId}".`);
    const supported = checkProfileForChip(
      { schema: PROFILE_SCHEMA, name, chipId: chip.id, action: request.action },
      chip,
    );
    if (!supported.ok) return fail(supported.code, supported.reason);

    const profile: Profile = {
      schema: PROFILE_SCHEMA,
      name,
      chipId: chip.id,
      action: request.action,
    };
    if (request.action !== "read") {
      if (request.source === "pick") {
        const path = await this.deps.pickOpenPath();
        if (!path) return fail("CANCELLED", "No file was chosen.");
        profile.image = (await describeImage(path)).image;
      } else if (request.source === "buffer") {
        if (!(request.data instanceof Uint8Array))
          return fail("INVALID_REQUEST", "The data must be a byte array.");
        const fit = checkWriteSize(chip, request.data.length);
        if (!fit.ok) return fail("SIZE_MISMATCH", fit.reason);
        const path = await this.deps.pickSavePath(basename(request.suggestedName ?? "image.bin"));
        if (!path) return fail("CANCELLED", "No file was chosen.");
        await writeFile(path, request.data);
        profile.image = (await describeImage(path)).image;
      } else {
        return fail("INVALID_REQUEST", `A ${request.action} profile needs an image file.`);
      }
      const fits = checkProfileForChip(profile, chip);
      if (!fits.ok) return fail(fits.code, fits.reason);
    }
    const id = randomUUID();
    await this.save(id, profile);
    return { ok: true, id };
  }

  async load(id: string): Promise<{ view: ProfileView; data?: Uint8Array } | null> {
    const profile = await this.read(id);
    if (!profile) return null;
    const { view, checked } = await this.view(id, profile);
    return checked && checked.status !== "missing" ? { view, data: checked.data } : { view };
  }

  /** The user agreed to use the file as it is now. */
  async accept(id: string): Promise<ProfileView | null> {
    const profile = await this.read(id);
    if (!profile) return null;
    if (profile.image) {
      const checked = await checkImage(profile.image);
      if (checked.status === "changed") {
        profile.image = {
          path: profile.image.path,
          size: checked.data.length,
          sha256: checked.sha256,
        };
        await this.save(id as string, profile);
      }
    }
    return (await this.view(id, profile)).view;
  }

  /** Another file for the image. Cancelling the dialog changes nothing. */
  async relink(id: string): Promise<ProfileView | null> {
    const profile = await this.read(id);
    if (!profile?.image) return null;
    const path = await this.deps.pickOpenPath();
    if (path) {
      profile.image = (await describeImage(path)).image;
      await this.save(id, profile);
    }
    return (await this.view(id, profile)).view;
  }

  async rename(id: string, name: string): Promise<ProfileView | null> {
    const clean = cleanName(name);
    const profile = await this.read(id);
    if (!clean || !profile) return null;
    profile.name = clean;
    await this.save(id, profile);
    return (await this.view(id, profile)).view;
  }

  async remove(id: string): Promise<void> {
    if (!isProfileId(id)) return;
    await unlink(this.file(id)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }

  async markRun(id: string, ok: boolean): Promise<void> {
    const profile = await this.read(id);
    if (!profile) return;
    profile.lastRun = { at: (this.deps.now?.() ?? new Date()).toISOString(), ok };
    await this.save(id as string, profile);
  }
}
