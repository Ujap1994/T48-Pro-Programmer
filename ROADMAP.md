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
| **Trace-verified** | Read only: the requests of a read are identical to the reference tool's (compared for every readable chip, without hardware); not yet tested on a real chip. |
| **Experimental** | Implemented from reference code; not verified. Use with a spare chip. |
| **Listed** | In the chip database; this version cannot read or program it yet. |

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

*Exit (reached):* 24LC64 read/verify/write through the GUI and CLI on real hardware, the same
flows green against the simulator, CI on three OSes, draft release published.

### Phase 2 — Memory families · `v0.2`
SPI flash (25xx), Microwire (93Cxx), parallel EEPROM/EPROM/flash, SRAM; file
formats BIN, Intel HEX, S-Record. Each family enters as *Experimental* or
*Trace-verified* and moves up as chips are tested.

### Phase 3 — Tools · `v0.2` (done)
- Programmer's calculator: BIN / OCT / DEC / HEX / ASCII / BCD, bit operations, two's complement,
  endianness, clickable bit grid, time as DS1307 registers.
- Hex editor: typing, undo/redo, find and replace with wildcards, fill, bookmarks, data inspector.
- Register view with configurable display and community-contributed register descriptions.
- Compare two buffers, checksums (CRC, sums, MD5, SHA), binary / Intel HEX / S-record import and export.
- Command line: `calc`, `checksum`, `diff`, `convert`.
- Dump history: every read and every pre-write backup is kept, with notes, compare, restore.
- Profiles ("jobs"): chip + action + file, run from the app or with `t48 job`. Favourites and recents in the chip picker.

### Phase 4 — Diagnostics · `v0.4`
- **Done in 0.4:** Diagnostics tab with the live supply rails (USB voltage judged), over-current flag, ZIF pin
  monitor with pull resistors, pin scan (stuck pins), and the empty-socket **self-test** (*experimental*: it sends
  exactly the reference tool's requests and passed on one real T48; one device, one run); `t48 diag` and `t48 selftest`.
- **Still open:** chip ID auto-detection, voltage/clock settings with database limits, logic-IC test, and the
  contact / orientation check (the pin monitor is the measuring tool for designing it; it is *not* that check).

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
| Insertion graphics | DIP8 confirmed on hardware; other packages follow in Phase 2 with their chip families | A photo or test per package |
| Contact / orientation check | Phase 1 (*experimental*) | Measurements on the device; the original software's method is not documented openly |
| RTC programming over adapter | Phase 6 | USB latency vs. bus timing (measured) |
| MCU / PLD / NAND / eMMC | Phase 5 | Per-family reference data and test chips |
| Programmer firmware update | **Not planned** | Brick risk |
| Auto-update | **Not planned** | Update *notification* only |

## Release packages

Built for every release by GitHub Actions. Each package is started once on its own platform
(against the simulator) before it is published. **Only macOS has been tested on real hardware.**

| Platform | Available now | Not available yet |
|----------|---------------|-------------------|
| macOS | arm64, x64 and universal: `.dmg` + `.zip` | |
| Windows | x64 and arm64: installer + portable | |
| Linux | x64 and arm64: AppImage, `.deb`, `.rpm`, pacman, `.tar.gz`, Flatpak; x64: Snap | Snap for arm64 (the quick Snap template is x64 only) |

Windows and Linux (Mint) are verified live on real hardware with the maintainer once the macOS
version runs cleanly; until then those builds are *untested*. Notes:

- Current Electron does not support Windows 7/8.
- macOS builds carry an ad-hoc signature only (no Apple developer certificate), so macOS asks for
  confirmation on first start. The README explains how.
- The Linux `.deb`, `.rpm` and pacman packages install the udev rule for the programmer; for the AppImage
  and the `.tar.gz` install [`packaging/linux/60-t48-programmer.rules`](packaging/linux/60-t48-programmer.rules) by hand.
- Every build checks its packages before they are published: all formats must exist, and the Linux packages
  must have the right name and contain the udev rule.
- Windows may need a WinUSB driver.
