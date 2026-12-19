# T48 Pro Programmer — Design

Status: approved by the project owner (scope, license, approach, feature list, update-check behaviour).
Date: 2026-12-19

## 1. Intent

The XGecu T48 is a capable universal chip programmer, but its official software
is Windows-only. This project is a free, open-source, cross-platform desktop
application (macOS first) that drives the T48 over USB. It is built for
**usability, stability, functionality and a clear UI**, and it is meant to be
used both interactively (GUI) and from scripts and other programs (CLI / Node
API), for example to program an RTC through the programmer's adapter sockets.

The project is **unofficial** and not affiliated with the hardware vendor.

## 2. Goals, non-goals, anti-goals

### Goals
- Read, write, verify, blank-check and erase the chips the T48 supports,
  starting with I²C EEPROMs (24Cxx) and growing family by family.
- A very clear chip picker (search, filters, favourites, recents) that shows
  *how to insert the chip* (ZIF socket position, pin 1, adapter) as a graphic.
- Safety first: contact / polarity / insertion checks, chip-ID comparison,
  over-current check before power is applied, automatic backup before writes.
- Hex editor, programmer's calculator (BIN / DEC / HEX / ASCII / BCD),
  configurable register / fuse views.
- A scriptable CLI and Node API with stable JSON output and exit codes.
- A built-in simulator so everything is testable without hardware.
- English and German UI, switchable at runtime (default: system language).
- Builds for every platform Electron can target, released from CI.
- Full English documentation with screenshots; videos at the end.

### Non-goals
- Flashing or modifying the programmer's own firmware (brick risk).
- Auto-updating. The app only *notifies* about newer releases (section 8).
- Re-implementing the vendor's proprietary software or shipping its files.
- Claiming support for a chip family that has not been exercised.

### Anti-goals (would make the project a failure even if it "works")
- A write that destroys a chip because a safety check was skipped.
- Personal data (names, e-mail addresses, local paths, serial numbers) leaking
  into the repository, logs, fixtures, screenshots or release assets.
- Support claims that outrun verification (see the support levels, section 7).

## 3. Constraints

- **Electron + Node.js + TypeScript.** No "local server + browser tab".
  Single instance; closing the window quits the app cleanly (also on macOS);
  `contextIsolation: true`, `sandbox: true`, no `nodeIntegration`.
- **License: GPL-3.0-or-later.** Protocol knowledge and the chip database are
  derived from the open-source *minipro* project (GPL-3.0-or-later). It is
  credited in `NOTICE`, the README and the About dialog.
- **Anonymity:** README and all repository data stay anonymised. Commits use
  the GitHub noreply identity.
- **Documentation, README, changelog and release notes are English only.**
  UI strings are German and English.
- **Hardware available:** one T48 and one 24LC64 (I²C EEPROM). Only that family
  can be hardware-verified by the maintainer. Everything else is verified
  against the simulator and recorded traffic and is labelled accordingly.
- Reference material (`TL866-master/`, the vendor's device list) is **not**
  committed. Only derived data is shipped.

## 4. Approaches considered

| # | Approach | Verdict |
|---|----------|---------|
| A | Re-implement the T48 protocol in TypeScript, using minipro as reference and test oracle | **Chosen.** One codebase, full control over progress/abort/timing, easy simulator, no per-platform native build of a CLI tool. |
| B | Spawn the `minipro` binary as a child process | Rejected. Needs a binary per OS/arch, text parsing, poor progress/abort, no low-level pin access (RTC use case). |
| C | Native C addon wrapping minipro code | Rejected. Multiplies the build matrix (node-gyp x ~14 targets) and hurts stability. |

minipro stays useful as a **cross-check**: our dumps and our USB byte traces are
compared with minipro's.

## 5. Architecture

```
packages/
  core/     Protocol, chip database, operations, safety checks, simulator.
            No Electron dependency. Used by GUI, CLI and tests.
  cli/      `t48` command (thin layer over core, JSON output, exit codes).
  app/      Electron app: main (USB, IPC), preload, renderer (UI).
data/       Derived chip database (JSON), insertion/package metadata,
            register descriptions (community-contributable JSON).
tools/      Build-time converters (XML -> JSON), trace recorder/replayer.
docs/       Documentation, screenshots, design and plan documents.
```

- **Transport interface** with three implementations: `UsbTransport`
  (the `usb` npm package, v3: a Rust/nusb based WebUSB-style binding, not libusb), `ReplayTransport` (recorded traces)
  and `SimulatorTransport` (a virtual T48 with virtual chips). All logic is
  written against the interface.
- **Device service** in the Electron main process owns the USB interface.
  Exactly one owner at a time; the renderer talks to it through a typed,
  validated IPC API exposed by the preload script.
- **Job engine:** every operation is a job with steps, progress, cancellation
  and a safe shutdown path (power off, pins released) on error or cancel.
- **Chip database:** converted at build time from the minipro XML to compact
  JSON, indexed for fast search. Entries not supported by our protocol layer
  are shown as "listed, not yet supported".
- **UI:** React + TypeScript + Vite (electron-vite). Unit tests with Vitest,
  end-to-end with Playwright for Electron.
- **i18n:** key-based catalogues (`en`, `de`), runtime switch, system default.

## 6. Safety model

1. **Power and over-current:** power is applied by the programmer when a
   transaction begins; the over-current (OVC) status can only be read
   afterwards. The app reads device status and firmware version first, begins
   the transaction, reads the OVC flag **immediately** and ends the transaction
   at once if it is set. The programmer's hardware current limit protects the
   chip meanwhile. An optional empty-socket hardware self-test (Phase 4)
   verifies the programmer's own over-current circuit.
2. **Insertion / contact check (experimental):** minipro has no such test for
   the T48 and the original software's method is not documented openly. The app
   will probe contacts and orientation with the programmer's pin primitives,
   designed from measurements, passive first. Until a check exists it is
   reported as **skipped** and is never shown as passed. A failed check blocks
   the operation with a plain-language explanation; it can be overridden only
   explicitly.
3. **Chip ID:** where a chip reports an ID, compare it with the selected
   device and warn on mismatch.
4. **Backup before write:** a timestamped dump is stored automatically.
5. **Hardware tests are opt-in** (environment flag) and never run in CI. After
   any write test the original chip contents are restored.
6. **Never** firmware update, never concurrent access with another program
   (minipro and the app must not hold the interface at the same time).

## 7. Support levels

Every chip family and feature carries a visible level:

- **Hardware-verified** — exercised on a real device and chip by the maintainer.
- **Trace-verified** — our traffic is byte-identical to recorded minipro/vendor
  traffic; exercised against the simulator only.
- **Experimental** — implemented from reference code, not yet verified.
- **Listed** — present in the database, protocol not implemented.

This is the honest answer to "what is possible when": the roadmap moves
families up these levels, and community reports move them further.

## 8. Update check (no auto-update)

- A background check against the public GitHub Releases API on start (and at
  most once a day), disabled by a setting. Generic User-Agent, no identifiers.
- If a newer version exists, a dialog shows the version and its release notes
  with three buttons: **Cancel**, **Download** (opens the release page /
  asset in the browser, never installs anything) and **Skip this version**
  (persisted; that version is not offered again, a later one is).
- Pre-releases are only offered if the running version is a pre-release.
- Failures (offline, rate limit) are silent.

## 9. Features

Everything in the approved list, grouped by delivery phase (details and dates
are in `ROADMAP.md`):

- **Phase 0 – Foundations:** hardware oracle (minipro) and traces, USB access
  from Electron (dev and packaged), repo, CI skeleton, release pipeline draft.
- **Phase 1 – Vertical slice (v0.1):** device connection and status, chip
  picker with insertion graphics, 24Cxx read / verify / write, safety checks,
  hex viewer/editor basics, CLI, simulator, replay tests, i18n, update check,
  CI on three OSes, draft release.
- **Phase 2 – Memory families:** SPI flash, Microwire, parallel EEPROM/EPROM,
  SRAM, file formats (BIN, Intel HEX, S-Record), erase/blank-check variants.
- **Phase 3 – Tools:** programmer's calculator (BIN/DEC/HEX/ASCII/BCD, bit ops,
  two's complement, endianness, CRC, time-to-bytes), register / fuse views
  with configurable presentation, diff, checksums, profiles ("jobs"), dump
  history, full hex editor (search/replace, bookmarks, undo/redo, fill).
- **Phase 4 – Diagnostics:** self-test, over-current status, live voltage
  readout, ZIF pin monitor, ID auto-detection, voltage/clock settings with
  database limits, logic-IC test.
- **Phase 5 – Controllers and logic devices:** MCU/PLD/NAND/eMMC families,
  fuses and lock bits.
- **Phase 6 – Automation and extras:** CLI polish (completion, dry-run, Node
  API), RTC assistant (DS1307, DS3231, PCF8563) if the pin-level measurements
  allow it, batch / serial-number programming, scripting API, device
  abstraction for other programmers.

## 10. Testing

- Unit tests for protocol encoding/decoding, database, calculator, formats.
- Integration tests with the simulator and replay traces (traces recorded from
  the real device during Phase 0 and afterwards).
- End-to-end UI tests (Playwright for Electron) on Windows, macOS and Linux CI.
- Differential tests against minipro where it is installed.
- Real-device tests are opt-in, local only, and restore chip contents.
- Request rates and timing quirks are **measured on the device**, not assumed.

## 11. Packaging and releases

Built by GitHub Actions on tags: build, test, publish.

- **Windows:** x64 and arm64, installer and portable.
- **macOS:** dmg + zip for universal, arm64 and x64.
- **Linux:** AppImage, deb, rpm, pacman, Snap, Flatpak, tar.gz, x64 and arm64.

The matrix is delivered incrementally; each target is added once its pipeline
is green. Windows 7/8 are not supported by current Electron. macOS builds are
unsigned unless a signing identity is provided; the README documents the
Gatekeeper workaround. Windows may need a WinUSB driver (to be
confirmed in Phase 0).

## 12. Risks and open items

- Firmware on the connected device vs. minipro's reference firmware — recorded
  as a Phase 0 finding before any protocol code is written.
- Native module (`usb`) inside Electron: asar-unpack behaviour must be proven from a
  packaged app (Phase 0 exit gate). **Done:** verified from plain Node, Electron and the packaged app.
- Where `pin_map` is resolved to physical ZIF pins (needed for both insertion
  graphics and the contact check) — located in Phase 0.
- Free I²C over ZIF pins for the RTC use case is limited by USB latency —
  measured in Phase 0/6.
- Windows driver situation and arm64 prebuilds for `usb`.

## 13. Left to the builder

Library choices inside the stated stack, UI layout details, icon artwork (SVG),
naming of internal modules, exact CI workflow structure.
