# Dump history, profiles, favourites and recents — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline) to implement
> this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Release 0.3.0: keep every dump (history), repeatable jobs (profiles, GUI and CLI),
favourites/recents in the chip picker, and an honest "in use" headline.

**Architecture:** Pure data rules live in `@t48/core` (`history/dumps.ts`, `profiles/profile.ts`),
the Electron main process owns all files and dialogs (the renderer only ever sends ids and bytes,
never paths), the renderer adds two tabs and picker features. The CLI gets `t48 job`.

**Tech Stack:** TypeScript strict, Vitest, Playwright (Electron), React 19, existing IPC pattern
(`CH` + `ipc-validate` + preload).

**Spec:** [`docs/superpowers/specs/2026-12-20-history-profiles-design.md`](../specs/2026-12-20-history-profiles-design.md)
(rulings 1–9 are binding), main design `2026-12-19-t48-programmer-design.md`.

## Global Constraints

- English for docs, README, changelog, release notes. UI strings exist in **both** `en.ts` and
  `de.ts` (a test checks key parity).
- The renderer imports only `@t48/core/tools` at run time (types via `import type`); no Node APIs.
- The renderer never supplies a file path. Ids are validated in main (`isDumpId`, UUID for profiles).
- Nothing personal in the repo, screenshots or test data: temp dirs only, no real paths or names.
- Tests never touch the real device (`T48_HARDWARE=1` stays opt-in).
- Never delete a pre-write backup or a dump with a note automatically.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; no session link.
- Verification commands: `npx vitest run <file>`, `npm run typecheck`, `npm run lint`,
  `npx prettier --check .`, `npm run test:e2e -- <spec>`.

## Review Focus

1. Two writers at once (two reads, a read while the user deletes) lose no dump and never share a file name.
2. Foreign files, garbage or hostile sidecars, a sidecar whose `.bin` is gone: listing never throws and never reads outside the folder.
3. Ids such as `../x`, `a/b`, `a\b`, `C:\x`, `x\0`: rejected in core and at IPC.
4. A profile image that changed or vanished never writes silently; `listed` chips, size mismatches and `force` are refused.
5. Disk full / read-only history folder: the read is still shown with a warning; a write still aborts before touching the chip when the backup cannot be saved.

---

### Task 1: Core — dump history

**Files:** Create `packages/core/src/history/dumps.ts`, `packages/core/test/history/dumps.test.ts`.
Modify `packages/core/src/safety/backup.ts` (+ `test/safety/backup.test.ts`), `packages/core/src/index.ts`.

**Interfaces — Produces:**
```ts
export const DUMP_SCHEMA = "t48-dump/1";
export type DumpKind = "read" | "backup";
export interface DumpRecord {
  id: string; fileName: string; kind: DumpKind; chipId: string | null; chipName: string;
  createdAt: string /* ISO UTC */; size: number; sha256: string | null; note: string; missing: boolean;
}
export function isDumpId(id: unknown): id is string; // /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/, no ".."
export class DumpNotFoundError extends Error {}
export class DumpHistory {
  constructor(dir: string);
  path(id: string): string; // throws on an invalid id
  add(i: { chip: ChipEntry; kind: DumpKind; data: Uint8Array; now?: Date; note?: string }):
    Promise<{ record: DumpRecord; duplicate: boolean }>;
  list(): Promise<DumpRecord[]>; // newest first; [] for a missing folder
  read(id: string): Promise<Uint8Array>;
  setNote(id: string, note: string): Promise<DumpRecord>; // trimmed, max 500 chars
  remove(id: string): Promise<void>;
  prune(p: { keepReads: number; maxReadBytes: number }): Promise<string[]>; // removed ids
}
```
`backupFileName(chip, now, attempt = 1, suffix = "")` gains the optional suffix (`"_read"` for reads);
`saveBackup(dir, chip, data, now)` keeps its signature and result, now also writes the sidecar
(`kind: "backup"`) and adds `id` to `SavedBackup`.

- [ ] **Step 1: Failing tests** in `dumps.test.ts` (temp dir per test, fixed `now`):
  `stores a read with a sidecar and lists it newest first`;
  `names reads <chip>_<stamp>_read.bin and never overwrites in the same second`;
  `two concurrent adds both survive with different files` (`Promise.all` of 5);
  `an identical read is not stored twice, an identical backup is`;
  `lists old backups without a sidecar, taking chip name and time from the file name` (chipId null, sha256 null);
  `ignores foreign files and garbage sidecars; a sidecar never redirects to another file` (a sidecar containing `"path": "/etc/passwd"` and `"fileName": "../x"` changes nothing);
  `marks a record whose data file is gone as missing`;
  `rejects ids with separators, dots, drive letters and NUL in path/read/remove/setNote`;
  `sets a trimmed note (500 chars max) and removes both files`;
  `prune removes only un-noted reads beyond the count and the size limit, oldest first, never backups`;
  `a sidecar that cannot be written does not fail a backup` (pre-create a directory named like the sidecar).
  In `backup.test.ts`: `saveBackup also writes a t48-dump/1 sidecar with the chip id`.
- [ ] **Step 2:** `npx vitest run packages/core/test/history packages/core/test/safety/backup.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3:** Implement. Data file `<id>.bin` written with `wx` (retry `_2`, `_3` … on `EEXIST`), sidecar `<id>.json`
  written via temp file + rename, errors swallowed for the sidecar only. `list()` reads sidecars first, then adds
  `*.bin` files matching `^(.+)_(\d{8}-\d{6})(_read)?(?:_(\d+))?\.bin$` that have no valid sidecar. Sidecar fields are
  validated one by one; paths in a sidecar are never used. A mutex (promise chain) serialises `setNote`, `remove`, `prune`.
  Hash with `hash("sha256", data)` from `../tools/checksum`.
- [ ] **Step 4:** same command — Expected: PASS; then `npm run typecheck && npm run lint`.
- [ ] **Step 5:** Commit `feat(core): dump history with sidecars; backups keep metadata`.

### Task 2: Core — profile schema and image check

**Files:** Create `packages/core/src/profiles/profile.ts`, `packages/core/test/profiles/profile.test.ts`; modify `packages/core/src/index.ts`.

**Interfaces — Produces:**
```ts
export const PROFILE_SCHEMA = "t48-profile/1";
export type ProfileAction = "read" | "write" | "verify";
export interface ProfileImage { path: string; size: number; sha256: string }
export interface Profile {
  schema: typeof PROFILE_SCHEMA; name: string; chipId: string; action: ProfileAction;
  image?: ProfileImage; lastRun?: { at: string; ok: boolean };
}
export class ProfileError extends Error {}
export function parseProfile(text: string): Profile;
export function serializeProfile(profile: Profile): string;
export function describeImage(path: string): Promise<{ image: ProfileImage; data: Uint8Array }>;
export type ImageCheck =
  | { status: "ok" | "changed"; data: Uint8Array; sha256: string }
  | { status: "missing" };
export function checkImage(image: ProfileImage, baseDir?: string): Promise<ImageCheck>; // relative path → baseDir
export function checkProfileForChip(p: Profile, chip: ChipEntry): { ok: true } | { ok: false; code: "UNSUPPORTED_CHIP" | "SIZE_MISMATCH"; reason: string };
```
- [ ] **Step 1: Failing tests:** `parses a valid profile and round-trips through serialize`;
  `rejects bad JSON, a wrong schema, an unknown action, an empty or 81-character name, a bad sha256, a negative size`;
  `write and verify need an image; read must not have one`;
  `rejects a profile that contains force (profiles cannot disable safety checks)`;
  `describeImage reports size and sha256 of a file`; `checkImage: ok, changed (same path, new bytes) and missing`;
  `checkImage resolves a relative path against baseDir`;
  `checkProfileForChip refuses listed chips for every action and write/verify images whose size does not fit the chip`.
- [ ] **Step 2:** `npx vitest run packages/core/test/profiles` — Expected: FAIL.
- [ ] **Step 3:** Implement (strict field-by-field parsing; unknown keys other than `force` are ignored, `force` is an error; `checkWriteSize` for the size rule).
- [ ] **Step 4:** PASS, typecheck, lint. **Step 5:** Commit `feat(core): profile schema (t48-profile/1) and image check`.

### Task 3: App main — settings, favourites/recents, `chips:byIds`

**Files:** Modify `packages/app/src/main/settings.ts`, `shared/api.ts`, `shared/channels.ts`, `preload/index.ts`, `main/index.ts`, `renderer/App.tsx` (default settings only); test `packages/app/test/settings.test.ts`.

**Interfaces — Produces:** `AppSettings` gains `historyKeepReads: number` (default 50, integer 0–1000),
`favoriteChips: string[]` (≤ 200, unique, each ≤ 200 chars), `recentChips: string[]` (≤ 12).
`export function withRecent(list: string[], id: string): string[]` (newest first, unique, max 12).
`T48Api.chips.byIds(ids: string[]): Promise<ChipEntry[]>` (order kept, unknown ids dropped, ≤ 300 ids).
The `jobRun` handler records `recentChips` once the request validated and the chip exists.

- [ ] **Step 1: Failing tests:** `defaults: keep 50 reads, no favourites, no recents`;
  `sanitises garbage (negative, fractional, 1e9, non-arrays, non-strings, duplicates, too long lists)`;
  `withRecent puts the chip first, drops the duplicate and keeps 12`; `favourites persist across a reload`.
- [ ] **Step 2:** `npx vitest run packages/app/test/settings.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implement settings + IPC + preload + `byIds` handler (non-array payload → `[]`).
- [ ] **Step 4:** PASS; typecheck; lint. **Step 5:** Commit `feat(app): favourites, recents and history settings`.

### Task 4: App main — history service and IPC

**Files:** Modify `main/device-service.ts`, `main/ipc-validate.ts`, `main/index.ts`, `shared/api.ts`, `shared/channels.ts`, `preload/index.ts`;
tests `packages/app/test/device-service.test.ts`, `packages/app/test/policies.test.ts`.

**Interfaces — Consumes:** `DumpHistory`, `isDumpId` (Task 1). **Produces:**
`DeviceServiceDeps` gains `history(): DumpHistory` and `keepReads(): number`.
`JobResult` read variant: `{ kind: "read"; data; saved?: { id: string; duplicate: boolean }; saveError?: string }`.
`T48Api.history`: `list(): Promise<DumpRecord[]>`, `read(id): Promise<Uint8Array | null>`,
`setNote(id, note): Promise<DumpRecord | null>`, `remove(id): Promise<boolean>`, `reveal(id): Promise<void>`.
`validateDumpId(raw): {ok:true,id:string}|{ok:false,message:string}`, `validateNote(raw)` (string ≤ 500).

- [ ] **Step 1: Failing tests:** `a read is stored in the history and reported as saved`;
  `reading the same chip twice stores one dump`; `keepReads 0 stores nothing and prunes nothing`;
  `a history folder that cannot be written does not fail the read and reports saveError`;
  `keepReads 2 keeps the two newest of three different reads and never touches backups`;
  `a write leaves its backup in the history with the chip id`;
  `validateDumpId rejects ../x, a/b, a\b, C:\x, NUL, empty and non-strings`; `validateNote caps length`.
- [ ] **Step 2:** `npx vitest run packages/app/test` — Expected: FAIL.
- [ ] **Step 3:** Implement. Read path: `readChip` → `history.add({kind:"read"})` + `prune({keepReads, maxReadBytes: 1 GiB})` inside try/catch.
  IPC handlers validate every id and resolve paths only through `DumpHistory`; `reveal` uses `shell.showItemInFolder`.
- [ ] **Step 4:** PASS; typecheck; lint. **Step 5:** Commit `feat(app): dump history service and IPC`.

### Task 5: App main — profile service and IPC

**Files:** Create `packages/app/src/main/profiles.ts`, `packages/app/test/profiles.test.ts`; modify `main/index.ts`, `shared/api.ts`, `shared/channels.ts`, `preload/index.ts`, `main/ipc-validate.ts`.

**Interfaces — Consumes:** Task 2 functions, `ChipDatabase`. **Produces:**
```ts
export interface ProfileView { id: string; profile: Profile; image: "none" | "ok" | "changed" | "missing";
  problem?: { code: string; message: string } }
export class ProfileService {
  constructor(deps: { dir: string; chips: ChipDatabase; pickOpenPath(): Promise<string | null>;
    pickSavePath(suggested: string): Promise<string | null>; now?(): Date });
  list(): Promise<ProfileView[]>;
  create(req: { name: string; chipId: string; action: ProfileAction; source: "none" | "pick" | "buffer";
    data?: Uint8Array; suggestedName?: string }): Promise<{ ok: true; id: string } | { ok: false; code: string; message: string }>;
  load(id: string): Promise<{ view: ProfileView; data?: Uint8Array } | null>;
  accept(id: string): Promise<ProfileView | null>;   // adopt a changed image (hash recomputed here)
  relink(id: string): Promise<ProfileView | null>;   // pick another file
  rename(id: string, name: string): Promise<ProfileView | null>;
  remove(id: string): Promise<void>;
  markRun(id: string, ok: boolean): Promise<void>;
}
```
Files: `<dir>/<uuid>.json`. Error codes: `UNKNOWN_CHIP`, `UNSUPPORTED_CHIP`, `SIZE_MISMATCH`, `CANCELLED`, `INVALID_REQUEST`.

- [ ] **Step 1: Failing tests** (stubbed pickers, temp dir): `creates read/write/verify profiles from a picked file and from the buffer (save dialog)`;
  `refuses a listed chip, an unknown chip, a wrong size, an empty name and a cancelled dialog`;
  `list ignores garbage files and reports image ok / changed / missing`;
  `load returns data only for ok and changed`; `accept stores the new hash; relink points to another file`;
  `rejects ids that are not UUIDs`; `markRun records time and result`; `a profile never contains force`.
- [ ] **Step 2:** `npx vitest run packages/app/test/profiles.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implement and wire IPC (`profiles:list|create|load|accept|relink|rename|remove|markRun`); `index.ts` passes Electron dialogs.
- [ ] **Step 4:** PASS; typecheck; lint. **Step 5:** Commit `feat(app): profile service and IPC`.

### Task 6: Renderer — favourites, recents, busy headline, history setting

**Files:** Modify `ChipPicker.tsx`, `ChipDetail.tsx`, `Header.tsx`, `Dialogs.tsx` (SettingsDialog), `App.tsx`, `i18n/en.ts`, `i18n/de.ts`, `styles.css`; create `renderer/lib/chip-lists.ts`; tests `renderer-lib.test.ts`, `e2e/library.spec.ts`.

**Interfaces — Produces:** `toggleFavorite(list: string[], id: string): string[]`; picker scope `"all" | "favorites" | "recent"`.
UI: a segmented control **All · Favourites · Recent**; a star button on each row and in the detail header
(`aria-pressed`, label "Add to favourites"/"Remove from favourites"); header shows
`device.busy` ("T48 is in use by another program") when `error.code === "DEVICE_BUSY"`;
Settings: number field "Keep the last N read dumps (0 = do not save reads)" and the history folder.

- [ ] **Step 1: Failing tests:** unit `toggleFavorite adds, removes and keeps the cap`; E2E `library.spec.ts`:
  `star a chip, see it under Favourites, still there after a restart`;
  `a chip used in a job appears under Recent`;
  `a busy interface shows "in use by another program"` (simulator `faults.busy` via `T48_SIM_FAULTS`? — if no env hook exists, add `T48_SIM_BUSY=1` to the simulator wiring in `main/index.ts` as a test hook).
- [ ] **Step 2:** `npx vitest run packages/app/test/renderer-lib.test.ts` and `npm run test:e2e -- library` — Expected: FAIL.
- [ ] **Step 3:** Implement. **Step 4:** PASS (unit + E2E), typecheck, lint, prettier. **Step 5:** Commit `feat(app): favourites, recents and an honest busy headline`.

### Task 7: Renderer — History tab

**Files:** Create `components/History.tsx`, `lib/history-view.ts`; modify `Tabs.tsx`, `App.tsx`, `i18n/*`, `styles.css`; tests `renderer-lib.test.ts`, `e2e/history.spec.ts`.

**Interfaces — Produces:** `summariseDiff(a, b): { identical: boolean; text: string }` using `diffBuffers`
(`"identical"` / `"{n} bytes differ in {m} ranges, first at 0x…"`); `shortHash(sha: string | null): string`.
Tab id `history`. Row = time, chip, kind badge (Read/Backup/Missing), size, short hash, note (inline edit),
actions **Open in editor**, **Restore…**, **Save as…**, **Show in folder**, **Delete…** (confirm).
Checkboxes + **Compare**: two selected rows, or one row against the editor buffer.
**Restore…** loads data, selects the chip, switches to the Chip tab and opens the normal write confirmation;
it is disabled without a chip id (old backups) and for `missing`.

- [ ] **Step 1: Failing tests:** unit `summariseDiff` cases; E2E: `a read appears in the history with chip, size and hash`;
  `a write shows its backup as Backup`; `edit a note, reload the tab, the note stays`;
  `open in editor shows the dump in the Editor tab`; `compare two dumps names the first differing address`;
  `restore asks for the normal write confirmation and writes after confirming`;
  `delete asks first and removes the files`; `a missing data file shows Missing and cannot be restored`.
- [ ] **Step 2:** run both — Expected: FAIL. **Step 3:** Implement. **Step 4:** PASS, typecheck, lint, prettier.
- [ ] **Step 5:** Commit `feat(app): history tab with open, compare, restore and notes`.

### Task 8: Renderer — Profiles tab

**Files:** Create `components/Profiles.tsx`; modify `Tabs.tsx`, `App.tsx`, `Actions.tsx` (button **Save as profile…**), `Dialogs.tsx`, `i18n/*`, `styles.css`; test `e2e/profiles.spec.ts`.

**Interfaces — Consumes:** Task 5 API. UI: list rows (name, chip, action badge, image name/size, status, last run);
**Run**, **Choose file…** (missing), **Use new file** (changed), **Rename**, **Delete…**. Creation dialog: name, chip
(current selection), action, image (none / choose file / current editor data). **Run** = load profile → select chip →
buffer → Chip tab → for `write` the normal confirmation dialog (it names the profile), for `verify`/`read` start directly;
`markRun` after the job. A `changed` image shows a dialog first ("The file changed since this profile was saved") with
**Use new file** / **Cancel**.

- [ ] **Step 1: Failing E2E:** `creates a write profile from a file, runs it, confirms, and the chip is written`;
  `a verify profile reports a match and a mismatch`; `a read profile stores the dump in the history`;
  `a changed file asks before use; cancelling writes nothing`; `a missing file offers Choose file…`;
  `a profile for a listed chip cannot be created`; `delete asks first`.
- [ ] **Step 2:** `npm run test:e2e -- profiles` — Expected: FAIL. **Step 3:** Implement. **Step 4:** PASS, typecheck, lint, prettier.
- [ ] **Step 5:** Commit `feat(app): profiles tab (save, run, repair)`.

### Task 9: CLI — `t48 job`

**Files:** Create `packages/cli/src/job.ts`; modify `run.ts`, `i18n.ts`, `bin` usage text; test `packages/cli/test/job.test.ts`; docs `docs/cli.md`.

**Interfaces — Consumes:** `parseProfile`, `checkImage`, `checkProfileForChip` (Task 2). **Produces:**
`t48 job FILE.json [--out FILE] [--backup-dir DIR] [--accept-changed] [--dry-run]`; a relative image path is resolved
against the profile file's folder. Exit codes as `write`/`verify`/`read`; image `missing` → 2 (`PROFILE_IMAGE_MISSING`),
`changed` without `--accept-changed` → 2 (`PROFILE_IMAGE_CHANGED`); `read` needs `--out`; **no `--force`**.

- [ ] **Step 1: Failing tests** (simulator): `runs a write profile: verified, backup created`; `a verify profile exits 5 on a mismatch`;
  `a read profile writes --out`; `a changed image is refused (exit 2) unless --accept-changed`; `a missing image exits 2`;
  `a profile with force is refused`; `a listed chip is refused`; `--json output names the profile and action`.
- [ ] **Step 2:** `npx vitest run packages/cli/test/job.test.ts` — Expected: FAIL. **Step 3:** Implement (reuse the `write`/`verify`/`read` code paths).
- [ ] **Step 4:** PASS; full `npx vitest run`. **Step 5:** Commit `feat(cli): t48 job runs a profile`.

### Task 10: Docs, screenshots, version

**Files:** Modify `README.md`, `ROADMAP.md`, `CHANGELOG.md`, `docs/user-guide.md` (sections 16–18), `docs/safety.md`, `docs/cli.md`,
`e2e/screenshots.spec.ts`, `docs/img/*`, package versions → `0.3.0`, `packages/app/package.json`.

- [ ] **Step 1:** Screenshots (history, profiles, favourites) only with temp `T48_USER_DATA` / `T48_BACKUP_DIR`; `npm run docs:screenshots`; then
  `strings` over every new PNG for the home folder, user name, e-mail — Expected: nothing.
- [ ] **Step 2:** Write docs (English only): user guide sections *16. Dump history*, *17. Profiles*, *18. Favourites and recents*;
  roadmap: Phase 3 fully done, remove the "Still open" line, Phase 1 text stays true now; README "More is planned" sentence;
  safety page: what is kept, what is never auto-deleted; changelog `[0.3.0]`.
- [ ] **Step 3:** `npx prettier --check . && npm run lint && npm run typecheck && npx vitest run && npm run test:e2e` — Expected: all green.
- [ ] **Step 4:** Commit `docs: 0.3.0 user guide, screenshots, roadmap and changelog`.

## Closing checks (after the final review, before merging)

- Whole-branch self-review against this plan and the spec; fixes test-first.
- Merge into `main` locally, re-run the full suite on the merged result, push, tag `v0.3.0`, watch the release run.
- Packaged macOS app from the release: SHA-256, version, real 24LC64 read (history gets an entry, equals the golden dump),
  one **profile-driven write of the marker and the restore from history** on the real chip, chip confirmed blank with `minipro` afterwards.
- Publish the release (`gh release edit v0.3.0 --draft=false --latest`), update the memory notes.
