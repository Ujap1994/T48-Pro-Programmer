# Phase 0–1: Foundations and Vertical Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove the T48 can be driven from Electron, then ship `v0.1.0`: 24Cxx I²C EEPROM read / verify / write through GUI and CLI, with safety checks, simulator, replay tests, three-OS CI and a draft release.

**Architecture:** TypeScript monorepo. `packages/core` holds the T48 protocol, chip database, operations, safety checks and a `Transport` abstraction with USB, replay and simulator implementations. `packages/cli` and `packages/app` (Electron) are thin layers over core. The reference tool `minipro` is the oracle: its traffic is recorded, and our implementation must reproduce it byte for byte.

**Tech Stack:** Node 24, TypeScript (strict), npm workspaces, `usb` (libusb), Electron + electron-vite + React, Vitest, Playwright (Electron), electron-builder, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-19-t48-programmer-design.md`

## Global Constraints

- Desktop app is Electron; single instance; closing the window quits the app (also on macOS); `contextIsolation: true`, `sandbox: true`, no `nodeIntegration`.
- License GPL-3.0-or-later; minipro credited in `NOTICE`, README and About dialog.
- UI in English and German, switchable at runtime, default = system language. README, docs, changelog, release notes: English only.
- No personal data in the repo, logs, fixtures, screenshots or release assets (no names, e-mail addresses, local paths, device serial numbers). Commits use the noreply identity.
- Never flash or modify programmer firmware. Never hold the USB interface concurrently with another program.
- Over-current (OVC) status is read **immediately after** the transaction begins (it does not exist before power is applied) and the transaction ends at once if it is set. See *Amendments*.
- Hardware tests are opt-in via `T48_HARDWARE=1`, never run in CI, and restore the chip's original contents.
- Update check: GitHub Releases API, generic User-Agent, no identifiers; buttons **Cancel**, **Download**, **Skip this version**; never installs anything; disable-able in settings.
- Reference material (`TL866-master/`, vendor device list) is never committed; only derived data is.
- Raw device dumps and unreviewed traces stay in the git-ignored `local/` folder.

## Amendments from Phase 0 findings (these supersede the task text below)

1. **`Transport` takes an endpoint:** `write(endpoint, data, timeoutMs?)`, `read(endpoint, length, timeoutMs?)`; endpoints are full USB addresses (`0x01`, `0x81`, `0x82`). Done in Task 4.
2. **`usb` is v3.x (Rust/nusb), not libusb.** Verified on the device (plain Node, Electron, packaged app). Error strings are recorded in `docs/hardware/phase0-findings.md`.
3. **Task 5 became `decodePackage()` / `packageLabel()`** (`packages/core/src/chips/package.ts`, `PackageInfo`) instead of `resolvePins()`: the database carries no ZIF placement. Every mention of `resolvePins` below means `decodePackage`; ZIF placement is a separate, explicit table `data/placement.json` (entries `unverified` until confirmed). `buildInsertionSvg` (Task 13) takes `{ label: string; pinCount: number; placement?: Placement }`.
4. **OVC is read after power-up**, not before (Tasks 8 and 9). `ovcStatus()` is called right after `beginTransaction`; `OvercurrentError` ends the transaction.
5. **Contact / orientation checks are experimental.** minipro has no T48 equivalent. Until a measured design exists, `preflight` reports `contacts` and `orientation` as `skipped`, never `pass` (Task 9). The simulator's `openPins` / `reversed` faults are used only once such a probe exists. Needs possible help from the maintainer (captures with the original software, or empty-socket captures).
6. **Windows and Linux Mint are verified live with the maintainer** after the macOS version is clean; until then they are untested.

## Review Focus

1. **Device unplugged or power-cycled mid-operation** → the job fails with a clear error; no silent partial success; the backup is kept. (Task 8)
2. **Interface already held by another program** (minipro, vendor software) → "device busy" message, no crash, no retry storm. (Task 4 error type, Task 10 simulator, Task 13 message)
3. **Write file size ≠ chip size** (too big, too small, empty) → refused with an explanation naming both sizes. (Task 7)
4. **Window closed or app quit while a job runs** → confirmation dialog; confirming cancels the job safely (power off) before exit. (Task 12)
5. **Hostile or odd update-check responses** (offline, HTTP 403/rate limit, malformed JSON, pre-release tags, skipped version) → silent, never crashes, skipped version stays skipped. (Task 12)

---

## Phase 0 — Foundations

### Task 1: Hardware oracle and golden dump

**Files:**
- Create: `local/` (git-ignored), `docs/hardware/phase0-findings.md`

**Produces:** the golden dump `local/24lc64.golden.bin` (8192 bytes) and a findings document other tasks cite.

- [ ] **Step 1: Install and identify.** `brew install minipro`; run `minipro --version`, `minipro -k` (list programmers) and record model and **firmware version** of the connected T48 in `docs/hardware/phase0-findings.md` (omit the serial number). Compare with minipro's reference firmware `01.1.39`; a mismatch is recorded as a finding.
- [ ] **Step 2: Read twice and compare.** `minipro -p "24LC64@SOIC8" -r local/a.bin` then `-r local/b.bin` (if the 8-pin DIP entry exists use that name; the exact database name is recorded). `cmp local/a.bin local/b.bin` must print nothing. Copy to `local/24lc64.golden.bin`.
- [ ] **Step 3: Document.** Record the exact chip name used, size (must be 8192), read duration, and any warnings. Commit only `docs/hardware/phase0-findings.md`.

### Task 2: USB trace capture and trace format

**Files:**
- Create: `tools/trace/format.md`, `tools/trace/capture.sh`, `packages/core/test/fixtures/` (later)

**Produces:** line-delimited JSON trace format `{"i":number,"dir":"out"|"in","ep":number,"hex":string}` and a captured trace of a minipro 24LC64 read in `local/`.

- [ ] **Step 1: Find the trace switch.** In the minipro source (`src/usb_nix.c`, `print_hex`) grep callers and `getenv`/compile flags that enable USB hex logging; record how in `tools/trace/format.md`.
- [ ] **Step 2: Capture.** Build minipro with the trace switch (outside the repo), run one 24LC64 read, convert its log to the JSON-lines format with `tools/trace/capture.sh`.
- [ ] **Step 3: Sanitize rule.** Traces must not contain serial numbers; the converter replaces serial-number bytes with zeros and notes it in the trace header. Verified by a unit test on a synthetic input (Task 3).
- [ ] **Step 4: Commit** the format doc and script.

### Task 3: Workspace scaffold and CI skeleton

**Files:**
- Create: `package.json` (workspaces `packages/*`), `tsconfig.base.json`, `.nvmrc` (24), `eslint.config.js`, `.prettierrc`, `packages/core/{package.json,tsconfig.json,src/index.ts}`, `packages/core/test/smoke.test.ts`, `.github/workflows/ci.yml`

**Produces:** `npm test` (Vitest, all workspaces), `npm run lint`, `npm run typecheck`, CI matrix `ubuntu-latest`, `macos-latest`, `windows-latest` running install, lint, typecheck, test.

- [ ] **Step 1: Failing test.** `packages/core/test/smoke.test.ts`: `expect(CORE_NAME).toBe("t48-core")` importing from `../src/index`.
- [ ] **Step 2: Run** `npm test` → FAIL (module missing).
- [ ] **Step 3: Implement** scaffold; `export const CORE_NAME = "t48-core"` in `src/index.ts`.
- [ ] **Step 4: Run** `npm test && npm run lint && npm run typecheck` → PASS.
- [ ] **Step 5: Push and verify** the CI run is green on all three OSes (`gh run watch`). Commit.

### Task 4: USB from Electron (exit gate)

**Files:**
- Create: `packages/app/{package.json,electron.vite.config.ts,src/main/index.ts,src/preload/index.ts,src/renderer/index.html}`, `packages/app/electron-builder.yml`, `packages/core/src/transport/{transport.ts,usb.ts}`

**Interfaces:**
- Produces: `interface Transport { open(): Promise<void>; close(): Promise<void>; write(data: Uint8Array, timeoutMs?: number): Promise<void>; read(length: number, timeoutMs?: number): Promise<Uint8Array>; }` in `transport.ts` (all later tasks consume it), and `class UsbTransport implements Transport` with `static async list(): Promise<{vid:number,pid:number}[]>` and distinct errors `DeviceNotFoundError`, `DeviceBusyError`.

- [ ] **Step 1: Failing test.** `usb.test.ts`: with the `usb` module mocked to throw `LIBUSB_ERROR_BUSY` on `claimInterface`, `UsbTransport.open()` rejects with `DeviceBusyError`; mocked empty device list → `DeviceNotFoundError`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** with the `usb` package (VID `0xA466`, PID `0x0A53`, interface 0, bulk endpoints found from the descriptor, not hard-coded). **Step 4: Run** → PASS.
- [ ] **Step 5: Electron smoke.** Main process opens the device in dev (`electron-vite dev`) and logs *only* `{vid,pid,firmware-less open ok}` — no serial. Native `usb` binaries are asar-unpacked in `electron-builder.yml`.
- [ ] **Step 6: Packaged proof.** `electron-builder --dir`, launch the packaged `.app`, confirm the open succeeds. Record result in `docs/hardware/phase0-findings.md`. **Gate:** do not continue to Phase 1 until this passes.
- [ ] **Step 7: Windows note.** Read minipro's `src/usb_win.c`; record whether a WinUSB/libusb driver (Zadig-style) is needed. Commit.

### Task 5: Pin map and ZIF mapping

**Files:**
- Create: `docs/hardware/pin-map.md`, `packages/core/src/chips/pinmap.ts`

**Interfaces:**
- Produces: `resolvePins(entry: {pinMap:number; packageDetails:number}): { package: string; pinCount: number; zifPins: number[] /* ZIF pin number per chip pin 1..n */; vcc: number[]; gnd: number[]; vpp: number[] }`.

- [ ] **Step 1: Locate** where minipro turns `pin_map` / `package_details` into ZIF pins (`src/database.c`, `t48_check_pins`, `t48_hardware_check`, `t48_set_pin_drivers`); document the decoding in `docs/hardware/pin-map.md`.
- [ ] **Step 2: Failing test** `pinmap.test.ts`: `resolvePins` for the 24LC64 entry (`pin_map 0x0000806b`, `package_details 0x08000b00`) returns `package: "DIP8"`, `pinCount: 8`, `vcc` and `gnd` each with one ZIF pin, and 8 distinct `zifPins`.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement** per the documented decoding. **Step 5: Run** → PASS.
- [ ] **Step 6: Cross-check on the device** (opt-in `T48_HARDWARE=1`): the contact check of the inserted chip must report exactly the `zifPins` computed. Record the result. Commit.

---

## Phase 1 — Vertical slice

### Task 6: Transport abstraction, replay transport, trace tooling

**Files:**
- Create: `packages/core/src/transport/{replay.ts,trace.ts}` (the `Transport` interface already exists from Task 4), `packages/core/test/transport/replay.test.ts`, `packages/core/test/fixtures/read-24lc64.trace.jsonl` (sanitized)

**Interfaces:**
- Consumes: `Transport` (Task 4).
- Produces:
  - `parseTrace(text: string): TraceEntry[]` with `TraceEntry = { i: number; dir: "out"|"in"; ep: number; hex: string }`
  - `class ReplayTransport implements Transport` — `constructor(trace: TraceEntry[])`; a `write` that differs from the next recorded `out` entry throws `TraceMismatchError` naming index, expected and actual hex.

- [ ] **Step 1: Failing tests:** `parseTrace` round-trips; `ReplayTransport` returns recorded `in` data in order; a differing `write` throws `TraceMismatchError` with the entry index; the serial-number sanitizer (Task 2) zeroes serial bytes in a synthetic input.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit the sanitized fixture and code.

### Task 7: Chip database

**Files:**
- Create: `tools/chipdb/convert.ts`, `packages/core/src/chips/{database.ts,types.ts}`, `data/chips.json` (generated, committed), `packages/core/test/chips/database.test.ts`, `docs/hardware/chip-db.md`

**Interfaces:**
- Produces:
  - `type SupportLevel = "hardware-verified"|"trace-verified"|"experimental"|"listed"`
  - `interface ChipEntry { id: string; name: string; manufacturer: string; type: "eeprom"|"mcu"|"pld"|"sram"|"logic"|"nand"|"emmc"|"vga"|string; package: string; protocolId: number; variant: number; codeSize: number; dataSize: number; pageSize: number; readBuffer: number; writeBuffer: number; chipId: number; voltages: number; pulseDelay: number; flags: number; chipInfo: number; pinMap: number; packageDetails: number; support: SupportLevel }`
  - `searchChips(query: string, filter?: { manufacturer?: string; type?: string; package?: string; support?: SupportLevel }): ChipEntry[]` — case-insensitive, matches name/manufacturer, ranks exact-prefix first.
  - `getChip(id: string): ChipEntry | undefined`
  - `checkWriteSize(chip: ChipEntry, bytes: number): { ok: true } | { ok: false; reason: string }` — reason names both sizes (Review Focus 3).

- [ ] **Step 1: Failing tests:** comma-separated XML names (`24LC64,24LC64@SOIC8,24LC64@TSSOP8`) become separate entries with `package` parsed from `@…` (default package from `packageDetails`); `searchChips("24lc64")` returns ≥ 2 entries, all `codeSize === 0x2000`, `pageSize === 32`; `checkWriteSize(24LC64, 8191)` and `(…, 0)` and `(…, 8193)` are `ok:false` with a reason containing `8192`; `getChip` of an unknown id is `undefined`.
- [ ] **Step 2–4:** run → FAIL; implement converter (streaming XML parse of minipro's `infoic.xml`, outside the repo; only the T48-relevant fields) and database module; run → PASS.
- [ ] **Step 5:** only 24Cxx entries are marked `experimental`/`trace-verified`/`hardware-verified` as earned; everything else `listed`. Document the source and license in `docs/hardware/chip-db.md`. Commit `data/chips.json` (check size; compress if > 10 MB).

### Task 8: T48 device protocol, status and I²C EEPROM operations

**Files:**
- Create: `packages/core/src/t48/{commands.ts,device.ts,ops-i2c.ts,errors.ts}`, `packages/core/test/t48/{device.test.ts,ops-i2c.test.ts}`

**Interfaces:**
- Consumes: `Transport`, `ReplayTransport` (Task 6), `ChipEntry` (Task 7), `resolvePins` (Task 5).
- Produces:
  - `interface DeviceInfo { model: "T48"; firmware: string; bootloader: boolean }` (serial deliberately excluded)
  - `class T48Device { static connect(t: Transport): Promise<T48Device>; info(): Promise<DeviceInfo>; ovcStatus(): Promise<{ overcurrent: boolean }>; beginTransaction(chip: ChipEntry): Promise<void>; endTransaction(): Promise<void>; readBlock(address: number, length: number): Promise<Uint8Array>; writeBlock(address: number, data: Uint8Array): Promise<void>; close(): Promise<void> }`
  - `type JobEvents = { onProgress?(done: number, total: number): void; signal?: AbortSignal }`
  - `readChip(dev: T48Device, chip: ChipEntry, ev?: JobEvents): Promise<Uint8Array>`; `writeChip(dev, chip, data: Uint8Array, ev?): Promise<void>`; `verifyChip(dev, chip, data: Uint8Array, ev?): Promise<{ ok: boolean; firstMismatch?: number }>`
  - Errors: `DeviceLostError` (transport failure mid-job), `OvercurrentError`, `JobAbortedError`.

- [ ] **Step 1: Failing tests (replay):** `T48Device.connect` over the Task 6 fixture returns `info().firmware` equal to the value in `phase0-findings.md`; `readChip` over the fixture yields bytes equal to the sanitized fixture dump and the `write` calls are byte-identical to the recorded `out` entries; `ovcStatus` is called before the first VCC-setting command (assert order on the transport log); a transport that throws mid-read → `readChip` rejects with `DeviceLostError` and the last command attempted is the power-off/end-transaction; aborting via `AbortSignal` → `JobAbortedError` and `endTransaction` was called.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** commands from the minipro reference (`src/t48.c`: begin/end transaction, read/write block, OVC status) with command IDs and field layouts copied into `commands.ts` as documented constants; `finally` always ends the transaction.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Hardware (opt-in).** With `T48_HARDWARE=1`: `readChip` of the inserted 24LC64 equals `local/24lc64.golden.bin`; our write traffic for a read is byte-identical to the Task 2 capture. Then, after backing up, a write test with a marker pattern, verify, **restore golden dump**, verify again. Record in findings; mark 24Cxx `hardware-verified` in the database only after this passes.
- [ ] **Step 6: Commit.**

### Task 9: Safety checks and backup

**Files:**
- Create: `packages/core/src/safety/{checks.ts,backup.ts}`, `packages/core/test/safety/checks.test.ts`

**Interfaces:**
- Consumes: `T48Device`, `resolvePins`, `ChipEntry`.
- Produces:
  - `preflight(dev: T48Device, chip: ChipEntry): Promise<PreflightReport>` with `PreflightReport = { ok: boolean; checks: { id: "ovc"|"contacts"|"orientation"|"chip-id"; status: "pass"|"fail"|"skipped"; message: string }[] }` — the order is `ovc` first, always before voltages.
  - `saveBackup(dir: string, chip: ChipEntry, data: Uint8Array, now: Date): Promise<string>` — file name `<chip>_<YYYYMMDD-HHMMSS>.bin`, never contains absolute user paths in returned messages.
  - `class PreflightFailedError { report: PreflightReport }`; override only through an explicit `{ force: true }` option on `writeChip` (Task 8 signature extended in this task).

- [ ] **Step 1: Failing tests (simulator or replay):** open pin on ZIF position 3 → `contacts: fail` and message names chip pin number; chip reversed (pins read back mirrored) → `orientation: fail`; chip-ID mismatch → `chip-id: fail`; chips without ID → `skipped`; `writeChip` without `force` after a failed preflight throws `PreflightFailedError` and performs no write; `saveBackup` file name matches `/^24LC64_\d{8}-\d{6}\.bin$/`.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit.

### Task 10: Simulator

**Files:**
- Create: `packages/core/src/simulator/{simulator.ts,virtual-chip.ts}`, `packages/core/test/simulator/simulator.test.ts`

**Interfaces:**
- Produces: `class SimulatorTransport implements Transport` — `constructor(opts?: { chip?: { id: string; contents?: Uint8Array }; faults?: { overcurrent?: boolean; openPins?: number[]; reversed?: boolean; unplugAfterBytes?: number; busy?: boolean } })`. It speaks the same wire format as the real device for the commands implemented in Task 8 (so `T48Device` runs unchanged), and `busy: true` makes `open()` throw `DeviceBusyError`.

- [ ] **Step 1: Failing tests:** every Task 8/9 behaviour (read, verify, write, restore, preflight failures, unplug mid-job, busy) passes against the simulator; the simulator and the replay trace agree on a read of the golden-pattern chip.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit.

### Task 11: CLI

**Files:**
- Create: `packages/cli/{package.json,src/index.ts,src/commands/*.ts}`, `packages/cli/test/cli.test.ts`

**Interfaces:**
- Produces: binary `t48` with `t48 devices`, `t48 info`, `t48 chips <query> [--json]`, `t48 read --chip <id> --out <file>`, `t48 write --chip <id> --in <file> [--verify] [--force] [--dry-run]`, `t48 verify --chip <id> --in <file>`; global `--json`, `--simulator`, `--lang en|de`. Exit codes: `0` ok, `1` generic error, `2` usage, `3` device not found/busy/lost, `4` preflight failed, `5` verify mismatch, `130` aborted. With `--json`, stdout is **only** one JSON object; logs go to stderr.

- [ ] **Step 1: Failing tests** run the CLI in-process with `--simulator`: `read` writes exactly 8192 bytes; `write` with a 8191-byte file exits `2` with a message naming `8192`; `verify` of a differing file exits `5` and `--json` stdout parses with `{ ok:false, firstMismatch:number }`; simulator with `openPins` exits `4`; `--dry-run` writes nothing.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit.

### Task 12: Electron app — device service, IPC, window behaviour, update check

**Files:**
- Create: `packages/app/src/main/{device-service.ts,ipc.ts,window.ts,update-check.ts,settings.ts}`, `packages/app/src/preload/api.ts`, `packages/app/test/{update-check.test.ts,device-service.test.ts}`

**Interfaces:**
- Consumes: core (`T48Device`, jobs, `preflight`, `searchChips`).
- Produces:
  - IPC (typed, validated, exposed as `window.t48`): `device.status()`, `device.onChange(cb)`, `chips.search(q, filter)`, `job.run(spec)`, `job.cancel(id)`, `job.onEvent(cb)`, `settings.get/set`, `update.check()`, `update.skip(version)`.
  - `checkForUpdate(current: string, fetchJson: () => Promise<unknown>, skipped: string[]): Promise<{ version: string; notes: string; url: string } | null>` — pure function, no network inside.
  - Window rules: `app.requestSingleInstanceLock()`; `window-all-closed` always calls `app.quit()` (also on darwin); closing during a running job shows a confirmation, confirming cancels the job and ends the transaction before quit.

- [ ] **Step 1: Failing tests** for `checkForUpdate`: newer version → object with notes; same/older → `null`; version in `skipped` → `null`; a *later* version than the skipped one → offered; malformed JSON / missing fields / rejected promise → `null` without throwing; pre-release tag offered only when `current` is itself a pre-release. `device-service.test.ts`: a second concurrent job request is rejected with a "busy" error; a job started with the simulator reports progress events monotonically.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. The real fetch uses `https://api.github.com/repos/Ujap1994/T48-Pro-Programmer/releases/latest`, User-Agent `t48-pro-programmer`, at most once per 24 h, setting `updateCheck: boolean` (default `true`).
- [ ] **Step 5: Manual/e2e check** (Task 14): update dialog shows version, notes, and exactly the buttons **Cancel / Download / Skip this version**. **Step 6:** commit.

### Task 13: Renderer UI — i18n, device status, chip picker with insertion graphic, job view, hex viewer

**Files:**
- Create: `packages/app/src/renderer/{App.tsx,i18n/{en.json,de.json,index.ts},views/{DeviceStatus.tsx,ChipPicker.tsx,InsertionGraphic.tsx,JobView.tsx,HexView.tsx,Settings.tsx,UpdateDialog.tsx},styles.css}`, `packages/app/src/renderer/test/*.test.tsx`, `packages/app/assets/icon.svg`

**Interfaces:**
- Consumes: `window.t48` (Task 12).
- Produces: `buildInsertionSvg(pins: ReturnType<typeof resolvePins>, chipName: string): string` — pure function returning an SVG string showing the ZIF socket, the chip at its position, **pin 1 marked**, VCC/GND marked, and a text caption; `t(key, params?)` with fallback to English and a test that `en.json` and `de.json` have identical key sets.

- [ ] **Step 1: Failing tests:** `buildInsertionSvg` for the 24LC64 contains a pin-1 marker and 8 pin elements; i18n key parity; `HexView` renders 8192 bytes virtualised (≤ 100 DOM rows) and highlights a selected range; `ChipPicker` filters by typing and shows the support-level badge and package.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. The default language is `navigator.language`-derived; the switch is in Settings and applies without restart.
- [ ] **Step 5:** icon as hand-written SVG (chip with ZIF-lever motif), referenced by the window, builder config, README and docs favicon. **Step 6:** commit.

### Task 14: End-to-end tests, screenshots, docs

**Files:**
- Create: `packages/app/e2e/{app.spec.ts,screenshots.spec.ts}`, `playwright.config.ts`, `README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `docs/{user-guide.md,cli.md,safety.md}`, `docs/img/*.png` (generated)

- [ ] **Step 1: Failing e2e** (Playwright for Electron, `--simulator`): app starts with one window; a second launch does not open a second instance; select 24LC64 → insertion graphic visible; read job → hex view shows 8192 bytes; write with simulator `openPins` shows the failed-preflight message and no write happens; language switch changes visible labels without restart; closing during a running job shows the confirmation; update dialog (mocked release) offers the three buttons and *Skip* suppresses the same version on the next start.
- [ ] **Step 2–4:** run → FAIL, fix, run → PASS on the local OS.
- [ ] **Step 5: Screenshots** are generated by `screenshots.spec.ts` from simulator mode into `docs/img/` — before committing, grep images' sources and the repo for personal paths and names.
- [ ] **Step 6: README** (English): what it is, **disclaimer** (open-source, may contain errors, no warranty, unofficial, use spare chips and keep backups), features, support levels, install (incl. macOS Gatekeeper note), usage with screenshots, CLI, roadmap link, contributing, license/NOTICE. Commit.

### Task 15: Release pipeline and v0.1.0

**Files:**
- Create: `.github/workflows/release.yml`, `packages/app/electron-builder.yml` (extend)

- [ ] **Step 1:** workflow on tag `v*`: install, lint, typecheck, unit + e2e on the matrix, then `electron-builder` per target; macOS first (universal, arm64, x64: dmg + zip), then Windows (x64/arm64 NSIS + portable), then Linux (AppImage, deb, rpm, pacman, tar.gz; Snap and Flatpak as they come green; x64 and arm64 runners). Each target that is not green yet is listed in `ROADMAP.md`, not silently dropped.
- [ ] **Step 2:** tag `v0.1.0-rc.1`, publish as **pre-release draft**, download an artifact and run it on this Mac against the real device (24LC64 read matches golden dump).
- [ ] **Step 3:** release notes (English) from `CHANGELOG.md`; publish `v0.1.0` only when Tasks 1–14 exit criteria hold. Update `ROADMAP.md` statuses.

## Self-review notes

- Spec coverage: Phase 0/1 bullets map to Tasks 1–15; update check (spec §8) → Task 12/13/14; i18n → 13; safety model (§6) → 8/9; support levels (§7) → 7; packaging (§11) → 15. Phases 2–6 intentionally get their own plans after Phase 0 findings.
- Names checked across tasks: `Transport`, `ReplayTransport`, `T48Device`, `ChipEntry`, `resolvePins`, `preflight`, `checkForUpdate`, `buildInsertionSvg` are defined once and consumed under the same names.
