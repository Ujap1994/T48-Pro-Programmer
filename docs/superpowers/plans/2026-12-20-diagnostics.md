# Diagnostics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline) to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Release 0.4.0: a Diagnostics tab (live supply rails and ZIF pin levels, pin scan, empty-socket self-test),
and `t48 diag` / `t48 selftest` on the command line.

**Architecture:** Protocol builders/parsers and the pure analysis live in `@t48/core` (`t48/diagnostics.ts`,
`diagnostics/`), the simulator learns the same commands (with fault injection) so everything is testable without
hardware, the main process holds the device for one *session* at a time (shared lock with chip jobs), the renderer
adds the tab.

**Tech Stack:** TypeScript strict, Vitest, Playwright (Electron), React 19, existing IPC pattern.

**Spec:** [`docs/superpowers/specs/2026-12-20-diagnostics-design.md`](../specs/2026-12-20-diagnostics-design.md)
(rulings 1–7 binding). Reference: minipro `t48.c` (`t48_hardware_check`, `t48_measure_voltages`, `t48_get_zif_state`).

## Global Constraints

- English docs; UI strings in both `en.ts` and `de.ts` (parity test). Renderer imports only `@t48/core/tools` at run time.
- Tests never touch the real device (`T48_HARDWARE=1` stays opt-in). No serial numbers or personal data in fixtures.
- **Nothing drives a pin except the self-test**, and the self-test only with `socketEmpty: true`.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; no session link.
- Checks: `npx vitest run <file>`, `npm run typecheck`, `npm run lint`, `npx prettier --check .`, `npm run test:e2e -- <spec>`.

## Review Focus

1. The self-test cannot start without the empty-socket confirmation: core, app and CLI each refuse on their own.
2. Every exit path of a session or the self-test (error, cancel, unplug, window close) ends with reset pin drivers and releases the USB interface.
3. A chip job and a live session never overlap, in either order.
4. A broken or hostile reply (short, all `ff`) never produces NaN rails or a crash; rates never exceed the measured limits.
5. No text anywhere claims a contact or orientation verdict.

---

### Task 1: Core — protocol builders, parsers and pin tables

**Files:** Create `packages/core/src/t48/diagnostics.ts`, `packages/core/test/t48/diagnostics.test.ts`; modify `packages/core/src/t48/device.ts`, `packages/core/src/index.ts`.

**Interfaces — Produces:**
```ts
export const DiagCmd = { RESET_PIN_DRIVERS: 0x2d, SET_VCC_PIN: 0x2e, SET_VPP_PIN: 0x2f, SET_GND_PIN: 0x30,
  SET_PULLUPS: 0x31, SET_PULLDOWNS: 0x32, MEASURE_VOLTAGES: 0x33, READ_PINS: 0x35, SET_OUT: 0x36 } as const;
export const ZIF_PINS = 48, ALL_PINS = 56;
export interface PinDriver { pin: number; byte: number; mask: number }
export const VPP_PINS: readonly PinDriver[]; VCC_PINS; GND_PINS;           // copied from the reference tool
export interface Rails { vpp: number; usb: number; vcc: number; vccio: number }   // volts, 2 decimals
export interface PinSample { overcurrent: boolean; levels: boolean[] }            // 56 entries, index 0 = pin 1
export function buildMeasureRequest(): Uint8Array;               // 16 bytes
export function parseMeasureReply(reply: Uint8Array): Rails;     // throws T48Error on a reply shorter than 24 bytes
export function buildReadPinsRequest(): Uint8Array;              // 8 bytes
export function parseReadPinsReply(reply: Uint8Array): PinSample; // the real reply has 16 bytes; throws below 15
export function buildDriverRequest(cmd: number, pin?: PinDriver): Uint8Array;  // 64 bytes (reset/pulls: 48)
export function buildSetOut(pin: number, level: boolean): Uint8Array;           // 8 bytes
```
`T48Device` gains `measureRails(): Promise<Rails>`, `readPins(): Promise<PinSample>`,
`setPulls(mode: "up" | "down"): Promise<void>`, `resetPinDrivers(): Promise<void>`,
`sendDriver(request: Uint8Array): Promise<void>` (raw write on the command endpoint, for the self-test).

- [ ] **Step 1: Failing tests:** `parses the real measure reply (VUSB 4.94 V, VPP 11.21 V, VCC 3.39 V, VCCIO 3.27 V)` with the recorded
  bytes `33 01 10 00 23 01 07 00 88 04 00 00 e2 05 00 00 e4 04 00 00 f1 07 00 00`; `parses the real read-pins reply (all low, no over-current)`;
  `a set bit means high and byte 1 is the over-current flag`; `rejects short and empty replies`; `builds the requests the reference tool sends (lengths and bytes)`;
  `the pin tables have 17 VPP, 34 VCC and 35 GND entries and no pin number above 56`; `T48Device sends measure / read / pulls / reset on the command endpoint` (with a recording transport).
- [ ] **Step 2:** `npx vitest run packages/core/test/t48/diagnostics.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3:** Implement. VCC is clamped at 0 (the reference tool's `- 0x14` underflows on an unsigned integer; a rail must never be negative or NaN). Rail arithmetic exactly as the reference: `vpp = raw*0xf78/0x1000`, `usb = raw*0xccf6/0x27000`,
  `vcc = raw*0xb32e/0x27000 - 0x14`, `vccio = raw*0x294/0x1000` (integer arithmetic, then `/100`).
- [ ] **Step 4:** PASS; `npm run typecheck && npm run lint`. **Step 5:** Commit `feat(core): diagnostics protocol (measure rails, read pins, pin drivers)`.

### Task 2: Core — simulator support with fault injection

**Files:** Modify `packages/core/src/simulator/simulator.ts`; test `packages/core/test/simulator/diagnostics.test.ts`.

**Interfaces — Produces:** `SimulatorOptions` gains `rails?: Partial<Rails>` (defaults: VPP 11.21, USB 4.94, VCC 3.39, VCCIO 3.27),
`pins?: { stuckLow?: number[]; stuckHigh?: number[] }` (pin numbers, 1-based) and `faults.protectionBroken?: "vpp" | "vcc"`.
`SimulatorTransport` exposes `driverCommands(): number[]` (every driver command received, for tests) and `driversReset(): boolean`.

Model: pull mode (`none` reads low, as the real device does), VPP/VCC/GND driver sets, pin outputs, stuck pins. A pin reads: driven output, else
driver (VPP/VCC → 1, GND → 0), else stuck level, else pull. A pin driven by GND **and** VPP/VCC raises the over-current flag in the read-pins reply
unless `protectionBroken` names that rail. `0x2d` clears everything.

- [ ] **Step 1: Failing tests:** `measure returns the configured rails and survives the round trip within 0.02 V`; `read pins follows pull-up / pull-down / none`;
  `a VPP driver reads high and a GND driver reads low on the driven pin only`; `a stuck-low pin reads low with a pull-up`; `GND + VPP on one pin sets over-current, unless protection is broken`;
  `reset clears drivers, outputs and pulls`; `the version reply and the chip flows are unchanged` (existing simulator tests stay green).
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS), typecheck, lint. **Step 5:** Commit `feat(core): simulator speaks the diagnostics commands`.

### Task 3: Core — analysis and self-test

**Files:** Create `packages/core/src/diagnostics/analysis.ts`, `packages/core/src/diagnostics/selftest.ts`, tests `packages/core/test/diagnostics/*.test.ts`;
modify `packages/core/src/t48/errors.ts`, `packages/core/src/failure.ts`, `packages/core/src/index.ts`.

**Interfaces — Produces:**
```ts
export type UsbLevel = "ok" | "low" | "bad" | "high";
export function assessUsbVoltage(volts: number): UsbLevel;     // 4.75–5.25 ok, 4.5–4.75 low, <4.5 bad, >5.25 high
export type PinClass = "follows" | "held-low" | "held-high" | "unstable";
export function classifyPin(down: boolean, up: boolean): PinClass;
export async function scanPins(device: T48Device): Promise<{ classes: PinClass[]; overcurrent: boolean }>;  // pull-down, read, pull-up, read, reset
export class SelfTestRefusedError extends T48Error {}           // code SELFTEST_REFUSED
export interface SelfTestCheck { id: string; group: "vpp" | "vcc" | "gnd" | "logic0" | "logic1" | "ocp-vpp" | "ocp-vcc"; pin?: number; ok: boolean; message: string }
export interface SelfTestReport { ok: boolean; errors: number; checks: SelfTestCheck[] }
export async function runSelfTest(device: T48Device, options: { socketEmpty: boolean; signal?: AbortSignal; onProgress?(done: number, total: number): void }): Promise<SelfTestReport>;
```
Port of `t48_hardware_check`: VPP (pull-down, expect 1), VCC (pull-down, expect 1), GND (pull-up, expect 0), logic 0 and 1 on every pin except 51/53/55 (0-based),
each time checking that no other pin shows the tested level; then the VPP and VCC over-current protection (GND on pin 1 together with VPP1 / VCC1 must raise the flag).
Over-current while testing a pin driver ends the test with `OvercurrentError` after reset. `finally` always sends reset.

- [ ] **Step 1: Failing tests:** `assessUsbVoltage boundaries`; `classifyPin covers all four cases`; `scanPins on the simulator: all follow, then a stuck-low pin is found`;
  `the self-test refuses without socketEmpty and sends no driver command`; `the self-test sends exactly the 506 requests of the reference fixture (selftest-minipro.requests.jsonl), byte for byte and in order`; `a healthy simulator passes with 0 errors and the expected number of checks`;
  `stuck pins and a broken protection are reported as failed checks (not thrown)`; `abort stops at once and still resets the drivers`;
  `over-current while driving a pin throws OvercurrentError and resets`; `a transport failure mid-test still attempts the reset`.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS), typecheck, lint. **Step 5:** Commit `feat(core): pin scan, USB voltage assessment and the empty-socket self-test`.

### Task 4: App main — diagnostics session and IPC

**Files:** Modify `packages/app/src/main/device-service.ts`, `main/index.ts`, `main/ipc-validate.ts`, `shared/api.ts`, `shared/channels.ts`, `preload/index.ts`; tests `packages/app/test/diagnostics-service.test.ts`, `policies.test.ts`.

**Interfaces — Produces:**
```ts
export type DiagEvent =
  | { type: "sample"; pins: boolean[]; overcurrent: boolean; rails?: Rails; at: number }
  | { type: "ended"; reason: "stopped" | "error"; message?: string };
T48Api.diagnostics: {
  start(options: { pulls: "none" | "up" | "down" }): Promise<{ ok: true; info: DeviceInfo } | { ok: false; failure: JobFailure }>;
  stop(): Promise<void>;
  setPulls(pulls: "none" | "up" | "down"): Promise<void>;
  scan(): Promise<{ ok: true; classes: PinClass[]; overcurrent: boolean } | { ok: false; failure: JobFailure }>;
  selfTest(request: { socketEmpty: boolean }): Promise<{ ok: true; report: SelfTestReport } | { ok: false; failure: JobFailure }>;
  onEvent(cb: (e: DiagEvent) => void): () => void;
}
```
`DeviceService` gets `startLive`, `stopLive`, `scan`, `selfTest`. The self-test is a job (`busy`, the close dialog asks). **Live is not `busy`**: it has its own flag `live`; a job request during Live is refused (`JOB_BUSY`), `startLive` during a job is refused, `closeDecision` gets `live` and closes without asking, `probe()` returns the last known state while live.
Rates: pins every 200 ms, rails every 1000 ms. `validateSelfTestRequest` accepts only `{ socketEmpty: true }` (anything else is `INVALID_REQUEST`).

- [ ] **Step 1: Failing tests:** `live session emits pin samples about every 200 ms and rails about every second (fake timers)`; `stop ends the session, resets the drivers and frees the lock`;
  `a job request during Live is refused; Live during a job is refused`; `setPulls changes the sampled levels`; `an unplugged device ends the session with an error event`;
  `scan classifies a stuck pin`; `self-test without socketEmpty is refused by the validator and by the service`; `self-test runs as an exclusive job and returns the report`;
  `closeDecision: a live session closes without asking, a running job or self-test still asks`; `the probe returns the last known state while live (never "in use")`.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS), typecheck, lint. **Step 5:** Commit `feat(app): diagnostics session and IPC`.

### Task 5: Renderer — Diagnostics tab

**Files:** Create `components/Diagnostics.tsx`, `lib/diagnostics-view.ts`; modify `Tabs.tsx`, `App.tsx`, `i18n/*`, `styles.css`; tests `renderer-lib.test.ts`, `e2e/diagnostics.spec.ts`.

UI: header facts (firmware, USB speed); **Live** toggle (off by default; leaving the tab or starting a job stops it); four rail cards (USB with a verdict, the others "as measured" with the note
"internal supply rails, not the voltage at the chip"); the over-current flag; the pin grid drawn like the ZIF socket (pins 1–24 up the right column, 25–48 down the left, ICSP/J pins in a small extra row),
a pull selector (*As is / Pull-down / Pull-up*, with the hint "resistors only, nothing is driven"), **Scan pins** (result colours + a list of stuck pins and "this is not a contact test");
**Self-test…** opens a dialog: warning "remove any chip from the socket", checkbox "The socket is empty", *Run* disabled until checked; the report lists failed checks first. Label *Experimental*.
`diagnostics-view.ts`: `pinGridLayout(): { pin: number; column: "right" | "left" | "extra"; row: number }[]`, `describeUsb(level)`.

- [ ] **Step 1: Failing tests:** unit `pinGridLayout covers pins 1–56 once, 1 at the bottom right`; E2E `the tab shows the rails and a USB verdict with the simulator`;
  `Live is off until started and stops when the tab is left`; `a stuck pin shows up after Scan pins` (`T48_SIM_STUCK_LOW=5` test hook); `Run is disabled until the empty-socket box is ticked`;
  `the self-test of a healthy simulator reports success`; `a chip job cannot start while Live runs` (button disabled with a hint); `no text says "contact ok" or "orientation ok"`.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS), typecheck, lint, prettier. **Step 5:** Commit `feat(app): diagnostics tab`.

### Task 6: CLI — `t48 diag` and `t48 selftest`

**Files:** Create `packages/cli/src/diag.ts`; modify `run.ts`, `i18n.ts`; test `packages/cli/test/diag.test.ts`; docs `docs/cli.md`.

`t48 diag [--pulls none|up|down] [--scan] --json`: firmware, USB speed, rails (+ USB verdict), over-current flag, pin levels (and classes with `--scan`).
`t48 selftest --socket-empty`: exit 0 pass, `5` when checks failed (list in JSON), `6` over-current, `2` without `--socket-empty` (nothing sent).

- [ ] **Step 1: Failing tests (simulator):** `diag prints rails and pins as JSON without a serial`; `--scan reports a stuck pin`; `selftest without --socket-empty exits 2 and sends no driver command`;
  `selftest passes on a healthy simulator`; `selftest exits 5 and names the failed pins when a pin is stuck`; `selftest exits 6 on over-current`.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS), full `npx vitest run`. **Step 5:** Commit `feat(cli): t48 diag and t48 selftest`.

### Task 7: Docs, screenshots, version

Modify `README.md`, `ROADMAP.md`, `CHANGELOG.md`, `docs/user-guide.md` (section 19), `docs/safety.md`, `docs/cli.md`, `docs/hardware/phase0-findings.md` (Finding 14: measured rails and timing),
`e2e/screenshots.spec.ts`, `docs/img/*`, versions → `0.4.0`.

- [ ] **Step 1:** screenshots (Diagnostics tab live; self-test dialog) with temp dirs only; privacy scan of the PNGs.
- [ ] **Step 2:** write the docs (English only). The self-test is documented as *Experimental*; the pin scan as "not a contact test".
- [ ] **Step 3:** full suite + E2E green. **Step 4:** Commit `docs: 0.4.0 diagnostics`.

## Closing checks

- Whole-branch self-review + advisor; fixes test-first. Branch CI on three OSes before merging.
- **Hardware (needs the maintainer):** (a) with the chip inserted: passive live view only (no pulls, no drivers) — compare rails/pins with the earlier recon;
  (b) **with an empty socket** (maintainer removes the chip): capture the reference tool's `minipro -t` traffic, run our self-test, compare the driver
  command sequences byte for byte, then reinsert the chip; (c) pull scan with the chip inserted only after the maintainer agrees.
  Until (b) is done the self-test stays labelled *Experimental* and the release notes say it has not run on a real programmer.
- Tag, release run, verify the packaged macOS app against the real device, publish, update memory.
