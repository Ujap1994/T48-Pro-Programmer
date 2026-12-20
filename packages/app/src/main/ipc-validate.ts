import { isDumpId } from "@t48/core";
import type { JobSpec, ProfileCreateRequest, PullMode } from "../shared/api";

const MAX_CHIP_ID = 200;
const MAX_DATA_BYTES = 64 * 1024 * 1024;
const RELEASE_PREFIX = "https://github.com/";
const MAX_IDS = 300;

export type Validation = { ok: true; spec: JobSpec } | { ok: false; message: string };

const bad = (message: string): Validation => ({ ok: false, message });

/** Checks a job request coming from the renderer and copies only the known fields. */
export function validateJobSpec(raw: unknown): Validation {
  if (typeof raw !== "object" || raw === null) return bad("The request is not an object.");
  const r = raw as Record<string, unknown>;
  if (r.kind !== "read" && r.kind !== "write" && r.kind !== "verify")
    return bad("Unknown job kind.");
  if (typeof r.chipId !== "string" || r.chipId.length === 0 || r.chipId.length > MAX_CHIP_ID) {
    return bad("Invalid chip id.");
  }
  if (r.kind === "read") {
    if (r.ignoreChipId !== undefined && typeof r.ignoreChipId !== "boolean")
      return bad("Invalid ignoreChipId flag.");
    return {
      ok: true,
      spec: {
        kind: "read",
        chipId: r.chipId,
        ...(r.ignoreChipId === true ? { ignoreChipId: true } : {}),
      },
    };
  }
  if (!(r.data instanceof Uint8Array)) return bad("The data must be a byte array.");
  if (r.data.length > MAX_DATA_BYTES) return bad("The data is too large.");
  if (r.kind === "verify")
    return { ok: true, spec: { kind: "verify", chipId: r.chipId, data: r.data } };
  if (r.force !== undefined && typeof r.force !== "boolean") return bad("Invalid force flag.");
  return { ok: true, spec: { kind: "write", chipId: r.chipId, data: r.data, force: r.force } };
}

/** Only https pages on github.com may be opened for the download. */
export function isDownloadUrl(url: unknown): boolean {
  if (typeof url !== "string" || !url.startsWith(RELEASE_PREFIX)) return false;
  try {
    return new URL(url).hostname === "github.com";
  } catch {
    return false;
  }
}

/** The ids of a `chips:byIds` request: strings of sane length, at most 300. */
export function sanitizeChipIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (id): id is string => typeof id === "string" && id.length > 0 && id.length <= MAX_CHIP_ID,
    )
    .slice(0, MAX_IDS);
}

const MAX_NOTE = 500;

/** A history id is a plain file name (see `isDumpId`); anything else never reaches the disk. */
export function validateDumpId(
  raw: unknown,
): { ok: true; id: string } | { ok: false; message: string } {
  return isDumpId(raw) ? { ok: true, id: raw } : { ok: false, message: "Invalid dump id." };
}

export function validateNote(
  raw: unknown,
): { ok: true; note: string } | { ok: false; message: string } {
  if (typeof raw !== "string" || raw.length > MAX_NOTE)
    return { ok: false, message: `The note must be text of at most ${MAX_NOTE} characters.` };
  return { ok: true, note: raw };
}

const MAX_PROFILE_TEXT = 200;

/** A request to create a profile. Known fields only: a path from the renderer is never used. */
export function validateProfileCreate(
  raw: unknown,
): { ok: true; request: ProfileCreateRequest } | { ok: false; message: string } {
  const bad = (message: string) => ({ ok: false as const, message });
  if (typeof raw !== "object" || raw === null) return bad("The request is not an object.");
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== "string" || r.name.length > MAX_PROFILE_TEXT) return bad("Invalid name.");
  if (typeof r.chipId !== "string" || r.chipId.length === 0 || r.chipId.length > MAX_CHIP_ID)
    return bad("Invalid chip id.");
  if (r.action !== "read" && r.action !== "write" && r.action !== "verify")
    return bad("Invalid action.");
  if (r.source !== "none" && r.source !== "pick" && r.source !== "buffer")
    return bad("Invalid source.");
  const request: ProfileCreateRequest = {
    name: r.name,
    chipId: r.chipId,
    action: r.action,
    source: r.source,
  };
  if (r.source === "buffer") {
    if (!(r.data instanceof Uint8Array)) return bad("The data must be a byte array.");
    if (r.data.length > MAX_DATA_BYTES) return bad("The data is too large.");
    request.data = r.data;
  }
  if (r.suggestedName !== undefined) {
    if (typeof r.suggestedName !== "string" || r.suggestedName.length > MAX_PROFILE_TEXT)
      return bad("Invalid file name.");
    request.suggestedName = r.suggestedName;
  }
  return { ok: true, request };
}

/** The pull setting of a diagnostics request. */
export function validateDiagPulls(
  raw: unknown,
): { ok: true; pulls: PullMode } | { ok: false; message: string } {
  const pulls =
    typeof raw === "object" && raw !== null ? (raw as { pulls?: unknown }).pulls : undefined;
  if (pulls === "none" || pulls === "up" || pulls === "down") return { ok: true, pulls };
  return { ok: false, message: "The pull setting must be none, up or down." };
}

/** The self-test drives voltages onto every pin: only an explicit `socketEmpty: true` gets through. */
export function validateSelfTestRequest(
  raw: unknown,
): { ok: true; socketEmpty: true } | { ok: false; message: string } {
  const flag =
    typeof raw === "object" && raw !== null
      ? (raw as { socketEmpty?: unknown }).socketEmpty
      : undefined;
  if (flag === true) return { ok: true, socketEmpty: true };
  return { ok: false, message: "The self-test needs the confirmation that the socket is empty." };
}
