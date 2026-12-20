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
24LC64 is 262 USB transfers (version, begin, 65 status polls, 64 block reads,
end); two independent captures have the same length and reproduce the golden
dump byte for byte. The version response contains the
device code and serial number, so traces are sanitized before they are
committed (see `tools/trace/format.md`).

## USB access from Electron (Task 4) — exit gate

**Finding 6 — the `usb` npm package (v3.x) works, but it is not libusb.** Version 3
is a Rust rewrite (nusb + napi-rs) with a WebUSB-style API and per-platform
native packages (including `win32-arm64` and `linux-arm64`). The design
originally assumed libusb. Verified on the real device:

| Environment | Result |
|-------------|--------|
| Plain Node 24 | find, open, claim interface 0, release: OK |
| Electron 45 (from source) | open + release: OK |
| **Packaged macOS app** (`electron-builder --dir`, arm64) | open + release: OK — native module found under `app.asar.unpacked` |

Interface 0 exposes four bulk endpoints (`0x01`, `0x81`, `0x02`, `0x82`, 512-byte packets).

**Finding 7 — real error messages (macOS).**

| Situation | Message |
|-----------|---------|
| Interface already held (second handle) | `claimInterface error: could not open interface for exclusive access (error 0xe00002c5)` |
| Read with nothing pending, 300 ms timeout | `Cancelled` |

`UsbTransport` classifies these (and the documented Windows `NOT_SUPPORTED` /
Linux permission cases) into distinct error types.

**Finding 8 — Windows driver (not verified).** minipro talks to the device
through **WinUSB** directly (`src/usb_win.c`), and `usb` v3 also needs a WinUSB
driver. The driver installed by the vendor software should therefore work; if
not, a WinUSB driver can be installed with Zadig. This could not be tested
without a Windows machine and is documented as such.

**Finding 9 — npm 11 blocks install scripts by default.** Electron's binary is
not downloaded automatically; `node node_modules/electron/install.js` (or an
`allowScripts` entry) is needed. `npm audit` reports findings only in
development-only tooling (`--omit=dev`: 0).

## Protocol and hardware verification (Task 8)

**Finding 10 — what minipro sends for a 24LC64 read and write.**

| Step | Transfers |
|------|-----------|
| Version request | `00 00 00 00 00` on `0x01`, 63-byte answer on `0x81` |
| Begin transaction | 64-byte message built from the database entry (powers the chip), followed by one status poll |
| Read | per 128-byte block: `0x0D` command, block on `0x82`, status poll |
| Write | per 32-byte block: `0x0C` command on `0x01`, 32-byte payload on `0x02`, status poll |
| End | `0x04` (no answer) |

minipro additionally runs a short begin / status / end transaction before a
write (its own chip-ID / adapter check) and a separate read transaction for
verification. Neither is needed for the write itself.

**Finding 11 — verified on the real device.** With `T48_HARDWARE=1` the app's
own implementation was run against the test chip:

- A read is byte-identical to the golden dump, and the bytes sent are identical to minipro's.
- A write of a marker pattern sends exactly the transfers minipro sends (256 blocks, payloads included), verifies, and the original (blank) contents were restored and confirmed with an independent minipro read.

Only the 24LC64 (DIP8) entry is therefore marked **hardware-verified**. Its
package variants and the rest of the 24Cxx family stay *experimental*.

**Finding 12 — over-current is read right after power-up.** The status poll that
follows BEGIN_TRANSACTION is the first point at which the over-current flag
exists; an over-current is handled by ending the transaction immediately.

## Chip placement in the ZIF socket (maintainer's photo)

**Finding 13 — how a DIP chip sits in the T48 socket.** A photo of the test chip (24LC64, DIP8) in the
socket, together with the IC symbol printed next to the socket, shows:

- The chip sits at the **lower end** of the 48-pin socket, away from the lever, occupying the last four
  rows.
- The **notch and the pin 1 dot are at the lower end**; pin 1 is the bottom right pin. Pins 1 to 4 run up
  the right column, pins 5 to 8 down the left column.
- The printed IC symbol (arrow pointing down, notch at the bottom, dot at the bottom right) shows the
  same convention.

The insertion graphic follows this and marks **DIP8** as verified. Other packages use the same rule but
stay *not verified* until they are confirmed on the device. The photo itself is not part of the
repository.

## Diagnostics (measured 2026-12-20, firmware 00.1.35, USB 2.0)

**Finding 14 — supply rails, pin reads and the reference self-test.** Measured on the real programmer with only
passive commands (nothing was driven), with the test chip in the socket:

- **Measure voltages (`0x33`)** returns 24 bytes and takes **30.6 ms**, very constant (95th percentile 30.8 ms,
  100 calls): an ADC conversion. USB read **4.94 V** (the version query says 4.95 V, so the formula matches).
  **At idle the other rails are not 0 V:** the VPP rail read 11.21 V, the VCC rail 3.39 V and VCCIO 3.27 V. They
  are the programmer's internal supply rails, not voltages at the chip, so only the USB voltage is judged.
- **Read pins (`0x35`)** takes **0.22 ms**; the reply has **16 bytes** (8 header, 8 bytes of pin bits, 56 pins:
  ZIF 1-48 plus 8 ICSP / J pins); byte 1 is the over-current flag (0 at idle). In the start state **every pin
  reads 0**, so a meaningful scan needs the pull resistors (`0x31` pull-up, `0x32` pull-down).
- The reference tool's **self-test (`minipro -t`)** was run against a fake USB layer (no hardware, see
  `tools/trace/selftest-reference.md`). It sends 506 requests: reset, pull-down / pull-up, one pin driver at a time
  (17 VPP, 34 VCC, 35 GND) each followed by a pin read, logic 0 and 1 on 53 pins, and the VPP / VCC over-current
  protection tests (GND and a supply on pin 1). It sends **no BEGIN_TRANSACTION and no rail-voltage command**: the
  pin drivers connect the idle rails (about 11 V on the VPP rail) to the pins. The test therefore runs **only with
  an empty socket**. The request lengths vary (48 / 64 / 10 bytes) and the logic test reuses its request buffer;
  the app reproduces both byte for byte (`packages/core/test/diagnostics/selftest.test.ts`).
- The reference tool also switches the pull resistors (`0x31` / `0x32`, via `set_zif_direction` in the bit-banged
  PROM paths of `prom.c`) while a chip is inserted and powered. That is a lead, not a measurement of our case
  (an unpowered chip).
- **Measured later the same day (empty and inserted socket):**
  - *Pin scan with the 24LC64 inserted* (pull-down, then pull-up): no stuck pins, no over-current, and independent
    `minipro` reads of the chip before and after equal the golden dump. This is one chip on one device.
  - *Real `minipro -t`* (traced build, **empty socket**): "Hardware test completed successfully!" in 0.9 s; the 506
    requests it sent are **identical, byte for byte**, to the fixture made with the fake USB layer. The programmer
    answered the pin reads with 16 bytes and set the over-current byte in exactly the two protection tests.
  - *Our self-test* on the same programmer (empty socket): passed, 192 checks, 0 errors, 840 ms; the 506 requests
    equal the reference sequence and **all 194 pin replies are identical** to those of the reference tool's run.
  - The self-test stays labelled *experimental*: one device, one run.

