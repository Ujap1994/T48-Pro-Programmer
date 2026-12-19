# Phase 0 findings

Facts measured on real hardware. Serial numbers and device codes are
deliberately **not** recorded here.

## Device and firmware (Task 1)

| Item | Value |
|------|-------|
| Programmer | XGecu T48, USB VID `0xA466` / PID `0x0A53`, USB 2.0 high speed (480 Mbps) |
| Firmware reported | `00.1.35` (`0x123`) |
| Reference tool | minipro 0.7.4 (Homebrew), expects T48 firmware `01.1.32` (`0x120`) |
| minipro source (git `main`) | expects `01.1.39` (`0x127`) |
| Supply voltage seen by the programmer | about 5.1 V (USB) |

**Finding 1 — firmware differs from the reference.** The device runs `0x123`.
minipro 0.7.4 runs with it and only warns "Firmware is newer than expected"
(`0x120` expected). The newest minipro sources expect `0x127`. Traces recorded
here therefore describe firmware `0x123`; the app must read the firmware
version and warn — never refuse — when it differs from the one it was verified
against. The programmer's firmware is never updated by this project.

**Finding 2 — "T48 support is not yet complete" (minipro).** The reference
tool itself flags T48 support as incomplete; our support levels
(see `ROADMAP.md`) stay conservative.

## Test chip (Task 1)

| Item | Value |
|------|-------|
| Chip | 24LC64, DIP8 (minipro device name `24LC64`) |
| Size | 8192 bytes (`0x2000`) |
| Read time (minipro) | about 0.8 s |
| Repeatability | two consecutive reads are byte-identical |
| Content | completely blank: all 8192 bytes are `0xFF` |

The golden dump is stored locally in the git-ignored `local/` folder and is
never committed. Committed fixtures are synthetic or sanitized.

**Finding 3 — the test chip is blank.** Restoring it after a write test means
writing `0xFF` everywhere, which is exactly what the golden dump contains.
Write tests must still use a marker pattern and verify before restoring, so
that a successful write is distinguishable from an unchanged blank chip.

## USB trace (Task 2)

**Finding 4 — tracing needs newer minipro sources.** The 0.7.4 release has no
USB trace code; the `DEBUG_USB` switch exists in the git `main` branch
(revision `3e2f491`, 2026-09-21), which also works with firmware `0x123`
(it only warns "Firmware is out of date", expecting `0x127`).

**Finding 5 — the recorded read is deterministic.** A full read of the
24LC64 is 197 USB transfers; two independent captures have the same length and
reproduce the golden dump byte for byte. The version response contains the
device code and serial number, so traces are sanitized before they are
committed (see `tools/trace/format.md`).
