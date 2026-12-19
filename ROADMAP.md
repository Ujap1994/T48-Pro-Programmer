# Roadmap

This roadmap says **what is planned, in which order, and how much to trust
each part**. It is a plan, not a promise: this is an open-source project, built
with a single test device, and it will contain bugs. See the disclaimer in the
[README](README.md).

Milestones are ordered by dependency, not by date. A phase is done when its
**exit criteria** are met, not when time has passed.

## How to read the support levels

| Level | Meaning |
|-------|---------|
| **Hardware-verified** | Exercised on a real T48 with a real chip. |
| **Trace-verified** | Our USB traffic is byte-identical to recorded reference traffic; tested with the simulator, not yet on a real chip. |
| **Experimental** | Implemented from reference code; not verified. Use with a spare chip. |
| **Listed** | In the chip database, protocol not implemented yet. |

Help moves things up this ladder: a test report with a real chip is the most
valuable contribution (see [CONTRIBUTING](CONTRIBUTING.md)).

## Phases

### Phase 0 — Foundations (feasibility)
- Identify device and firmware version; compare with the reference firmware.
- Read the test chip with the reference tool (`minipro`), record USB traffic.
- Prove USB access from Electron — in development **and** from a packaged app.
- Repository, license, CI skeleton, draft release pipeline.

*Exit:* byte traces recorded; packaged app talks to the device; CI green on
Windows, macOS and Linux.

### Phase 1 — Vertical slice · `v0.1`
- Device connection and status.
- Chip picker with search, filters, favourites, recents and **insertion graphics**.
- I²C EEPROM (24Cxx): read, verify, write, blank/erase where applicable.
- Safety checks: contact / orientation, chip ID, over-current before power-on,
  automatic backup before writes.
- Hex viewer/editor (basic), simulator, replay tests.
- CLI (`t48`) with JSON output and exit codes.
- English/German UI, update notification (no auto-update).

*Exit:* 24LC64 read/verify/write through GUI and CLI on real hardware, the same
flows green against the simulator, CI on three OSes, draft release published.

### Phase 2 — Memory families · `v0.2`
SPI flash (25xx), Microwire (93Cxx), parallel EEPROM/EPROM/flash, SRAM; file
formats BIN, Intel HEX, S-Record. Each family enters as *Experimental* or
*Trace-verified* and moves up as chips are tested.

### Phase 3 — Tools · `v0.3`
- Programmer's calculator: BIN / DEC / HEX / ASCII / BCD, bit operations,
  two's complement, endianness, CRC, time-to-bytes.
- Register / fuse views with configurable presentation (hex/bin/dec, bit names,
  grouping) and community-contributed register descriptions.
- Diff of two dumps, checksums (CRC, MD5, SHA), profiles ("jobs"),
  dump history, full hex editor (search/replace, bookmarks, undo/redo, fill).

### Phase 4 — Diagnostics · `v0.4`
Self-test, over-current status, live voltage readout, ZIF pin monitor, chip ID
auto-detection, voltage/clock settings with database limits, logic-IC test.

### Phase 5 — Controllers and logic devices · `v0.5`
MCU / PLD / NAND / eMMC families, fuses and lock bits. Expect the longest
verification tail here; most entries will start as *Experimental*.

### Phase 6 — Automation and extras · `v1.0`
- CLI polish: shell completion, `--dry-run`, Node API.
- **RTC assistant** (DS1307, DS3231, PCF8563) — *if* pin-level timing measured
  on the device allows it.
- Batch and serial-number programming, scripting API.
- Device abstraction so other programmers can be added.
- Tutorial videos.

## What is possible when (honest summary)

| Area | Earliest | Depends on |
|------|----------|------------|
| 24Cxx I²C EEPROM | Phase 1 | Test chip available — verifiable now |
| SPI / Microwire / parallel memories | Phase 2 | Community test reports for *Hardware-verified* |
| Calculator, hex editor, diff, formats | Phase 1–3 | Nothing external |
| Over-current check after power-up, chip-ID check, backup before write | Phase 1 | Nothing external |
| Contact / orientation check | Phase 1 (*experimental*) | Measurements on the device; the original software's method is not documented openly |
| RTC programming over adapter | Phase 6 | USB latency vs. bus timing (measured) |
| MCU / PLD / NAND / eMMC | Phase 5 | Per-family reference data and test chips |
| Programmer firmware update | **Not planned** | Brick risk |
| Auto-update | **Not planned** | Update *notification* only |

## Release packages

Planned for every release; each target is switched on when its pipeline is
green, so the first releases may contain fewer.

| Platform | Packages |
|----------|----------|
| Windows | x64 and arm64: installer + portable |
| macOS | universal, arm64, x64: `.dmg` + `.zip` |
| Linux | x64 and arm64: AppImage, deb, rpm, pacman, Snap, Flatpak, tar.gz |

Notes: Windows and Linux (Mint) are verified live on real hardware with the
maintainer once the macOS version runs cleanly; until then those builds are
*untested*. Linux packages ship udev rules. Current Electron does not support Windows 7/8. macOS builds are unsigned
unless a signing identity is configured (the README explains how to open them).
Windows may need a libusb-compatible driver.
